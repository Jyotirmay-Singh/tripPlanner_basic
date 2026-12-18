"""Match a legacy UPI report to one existing, effective manual ledger payment."""

from services.coverage_support import cash_fingerprint, financial_fingerprint, fingerprint
from utils.settlement_gate import decimal_amount


def approval_basis(ledger, *, payments=None):
    """Fingerprint the effective financial inputs to a legacy recommendation."""
    trip = ledger.trip
    currency = trip.get("currency", "INR")
    members = ledger.accounting_members or trip["members"]
    return fingerprint({
        "currency": currency,
        "simplify_debts": trip.get("simplify_debts", True),
        "members": [(member["id"], member.get("kind"), member.get("family_member_ids"),
                     len(member.get("family_members", []))) for member in members],
        "expenses": sorted(financial_fingerprint(row) for row in ledger.expenses),
        "settlements": sorted(cash_fingerprint(row, currency) for row in ledger.settlements),
        "payments": sorted(cash_fingerprint(row, currency)
                           for row in (ledger.payments if payments is None else payments)),
        "adjustments": ledger.adjustments,
    })


def original_payable_still_identifiable(ledger, attempt):
    basis = attempt.get("approval_basis")
    if not basis:
        return False
    if approval_basis(ledger) == basis:
        return True

    # A separate guarded settlement carries its own cash-leg identity. A manual
    # payment or a user-entered UPI reference cannot establish a separate transfer.
    prior_payments = [
        row for row in ledger.payments
        if not (
            row.get("source") in {"upi_recipient_confirmed", "expense_receipt_confirmed"}
            and row.get("payment_attempt_id") not in {None, attempt["id"]}
            and row.get("from_member_id") == attempt["from_member_id"]
            and row.get("to_member_id") == attempt["to_member_id"]
            and (row.get("created_at") or "") > attempt["initiated_at"]
        )
    ]
    return approval_basis(ledger, payments=prior_payments) == basis


def payment_snapshot(payment):
    return {
        "id": payment["id"],
        "from_member_id": payment.get("from_member_id"),
        "to_member_id": payment.get("to_member_id"),
        "currency": payment.get("currency", "INR"),
        "amount": str(decimal_amount(payment.get("amount"))),
        "created_at": payment.get("created_at"),
    }


def payment_root(ledger, payment):
    """Resolve correction replacements back to the original ledger entry."""
    seen = set()
    while payment:
        source_id = f"payments:{payment['id']}"
        if source_id in seen or payment.get("payment_attempt_id") or payment.get("settlement_intent_id"):
            return None
        previous = payment.get("original_source_id")
        if not previous:
            return payment["id"]
        seen.add(source_id)
        payment = ledger.historical_sources.get(previous)
    return None


def review_candidates(ledger, attempt):
    report_amount = decimal_amount(attempt.get("source_amount"))
    currency = ledger.trip.get("currency", "INR")
    if report_amount <= 0 or currency != attempt.get("source_currency"):
        return []
    candidates = []
    for payment in ledger.payments:
        if (payment.get("from_member_id") != attempt.get("from_member_id")
                or payment.get("to_member_id") != attempt.get("to_member_id")
                or payment.get("currency", "INR") != currency
                or decimal_amount(payment.get("amount")) != report_amount):
            continue
        root = payment_root(ledger, payment)
        if root:
            snapshot = payment_snapshot(payment)
            candidates.append((root, {**snapshot, "fingerprint": fingerprint(snapshot)}))
    candidates.sort(key=lambda candidate: (str(candidate[1]["created_at"] or ""), candidate[1]["id"]), reverse=True)
    return candidates


def current_link_state(link, effective_payments):
    payment = effective_payments.get(link["payment"]["id"])
    if payment and fingerprint(payment_snapshot(payment)) == link["payment_fingerprint"]:
        return "current"
    return "changed"

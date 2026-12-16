"""Match a legacy UPI report to one existing, effective manual ledger payment."""

from services.coverage_support import fingerprint
from utils.settlement_gate import decimal_amount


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

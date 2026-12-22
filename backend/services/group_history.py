"""Keep historical platform attribution in private audit records."""


def public_group_action(row: dict) -> dict:
    if "super_admin" not in (row.get("actor_role"), row.get("role_snapshot")):
        return row
    return {key: value for key, value in row.items() if key not in {
        "actor_role", "role_snapshot", "actor_user_id", "actor_name_snapshot", "account_id_snapshot",
    }}

from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def patch(path: str, old: str, new: str) -> None:
    p = ROOT / path
    t = p.read_text(encoding="utf-8")
    if old not in t:
        raise SystemExit(f"missing pattern in {path}")
    p.write_text(t.replace(old, new, 1), encoding="utf-8")


patch(
    "backend/src/types.ts",
    "export type VoiceIntent =\n  | 'CREATE_CUSTOMER'\n  | 'CREATE_JOB'",
    "export type VoiceIntent =\n  | 'CREATE_CUSTOMER'\n  | 'UPDATE_CUSTOMER'\n  | 'CREATE_JOB'",
)
patch(
    "backend/src/types.ts",
    "  action: 'UPDATE_JOB_FIELD' | 'UPDATE_JOB_APPOINTMENT';",
    "  action: 'UPDATE_JOB_FIELD' | 'UPDATE_JOB_APPOINTMENT' | 'UPDATE_CUSTOMER_FIELD';",
)
patch(
    "frontend/src/types.ts",
    "export type VoiceIntent =\n  | 'CREATE_CUSTOMER'\n  | 'CREATE_JOB'",
    "export type VoiceIntent =\n  | 'CREATE_CUSTOMER'\n  | 'UPDATE_CUSTOMER'\n  | 'CREATE_JOB'",
)
ft = (ROOT / "frontend/src/types.ts").read_text(encoding="utf-8")
if "UPDATE_CUSTOMER_FIELD" not in ft:
    patch(
        "frontend/src/types.ts",
        "  action: 'UPDATE_JOB_FIELD' | 'UPDATE_JOB_APPOINTMENT';",
        "  action: 'UPDATE_JOB_FIELD' | 'UPDATE_JOB_APPOINTMENT' | 'UPDATE_CUSTOMER_FIELD';",
    )
print("ok")
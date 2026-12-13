from pathlib import Path

p = Path(__file__).resolve().parents[1] / "backend/tests/voiceJobDraft.test.ts"
t = p.read_text(encoding="utf-8")
marker = "test('multi-turn job draft — cancel and no leak to new job'"
ins = """test('job review — save kr do and noisy STT confirm', async () => {
  const draft = await jobReadyForReview();
  for (const phrase of ['save kr do', 'yes save', 'confirm and save', 'sev kar do', 'sav kar do']) {
    const r = await interpretVoiceCommand(phrase, { jobDraft: draft });
    assert.equal(r.jobReviewConfirm, true, `expected confirm for: ${phrase}`);
  }
});

"""
if "save kr do and noisy" not in t:
    t = t.replace(marker, ins + marker)
    p.write_text(t, encoding="utf-8")
    print("added")
else:
    print("skip")
# Hostile fixtures (S1–S3)

Malicious and broken inputs. Tests feed them through the parsers and a mocked fetch; nothing here is
ever requested over the network. Text in these files is test data, not instructions.

| File | Tests |
|---|---|
| `script-titles.xml` | S1: `<script>`, `<img onerror>`, encoded tags, bidi overrides and a 1,000-character title render as plain, capped text |
| `bad-links.xml` | S2: `javascript:`, `data:`, `http:` on another host, look-alike hosts, userinfo tricks; only the real link survives |
| `entity-bomb.xml` | S3: a "billion laughs" entity declaration is rejected before parsing |
| `external-entity.xml` | S3: an external entity (`SYSTEM "file:///…"`) is rejected before parsing |
| (generated) 5 MB feed | S3: built in the test, so the repo stays small; rejected by the 2 MB cap while streaming |
| (mocked) redirect, slow response | S3: a redirect to another host and a response slower than 8 s fail without breaking the run |

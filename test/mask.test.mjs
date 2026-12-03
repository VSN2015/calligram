import test from 'node:test';
import assert from 'node:assert/strict';
import { MASK_CHAR, maskSecrets } from '../lib/mask.mjs';

const A = (n, c = 'zQ9') => c.repeat(Math.ceil(n / c.length)).slice(0, n); // fake body: letters outside a-f plus a digit, so it is never plain hex
const stars = (s) => s.replace(/[^\r\n]/g, MASK_CHAR);
const KEYS = [
  ['anthropic', 'sk-ant-' + A(40)], ['openai', 'sk-' + A(48)], ['openai project', 'sk-proj-' + A(60)],
  ['github', 'ghp_' + A(36)], ['github fine-grained', 'github_pat_' + A(40)], ['gitlab', 'glpat-' + A(20)],
  ['slack bot', 'xoxb-' + A(30)], ['slack app', 'xapp-1-' + A(30)], ['aws', 'AKIA' + 'ABCD1234EFGH5678'],
  ['google', 'AIza' + A(35)], ['stripe live', 'sk_live_' + A(24)], ['stripe restricted', 'rk_test_' + A(24)],
  ['npm', 'npm_' + A(36)], ['sendgrid', 'SG.' + A(22) + '.' + A(43)], ['huggingface', 'hf_' + A(34)],
  ['jwt', 'eyJ' + A(20) + '.eyJ' + A(30) + '.' + A(30)],
];

test('each token pattern is masked to the same length and the surrounding text is untouched', () => {
  for (const [name, key] of KEYS) {
    const r = maskSecrets(`Use ${key} now, then stop.`);
    assert.equal(r.text, `Use ${'*'.repeat(key.length)} now, then stop.`, name);
    assert.equal(r.count, 1, name);
  }
});
test('a PEM private key block is masked whole, keeping line breaks; an unterminated block too', () => {
  const body = [A(64), A(64, 'xY7'), A(40, 'qZ9')];
  const pem = ['-----BEGIN RSA PRIVATE KEY-----', ...body, '-----END RSA PRIVATE KEY-----'].join('\n');
  const r = maskSecrets(`before\r\n${pem}\r\nafter`);
  assert.equal(r.text, `before\r\n${stars(pem)}\r\nafter`);
  assert.equal(r.text.split('\n').length, pem.split('\n').length + 2);
  const cut = ['-----BEGIN OPENSSH PRIVATE KEY-----', ...body.slice(0, 2)].join('\n');
  assert.equal(maskSecrets(`x\n${cut}`).text, `x\n${stars(cut)}`);
});
test('public keys, certificates and a bare mention of a private key header are not masked', () => {
  for (const s of [`-----BEGIN PUBLIC KEY-----\n${A(64)}\n-----END PUBLIC KEY-----`, `-----BEGIN CERTIFICATE-----\n${A(64)}\n-----END CERTIFICATE-----`,
    'Look for -----BEGIN PRIVATE KEY----- in the file and then remove the whole block from the repository history.'])
    assert.deepEqual(maskSecrets(s), { text: s, count: 0 });
});
test('only the value of an assignment, bearer header or URL password is masked', () => {
  const cases = [
    ['password = "hunter2hunter2"', `password = "${'*'.repeat(14)}"`],
    ['PASSWORD=S3cr3tP@ssw0rd!', `PASSWORD=${'*'.repeat(15)}`],
    ['api_key: abc123DEF456ghi', `api_key: ${'*'.repeat(15)}`],
    ['{"token": "Zm9vYmFyMTIzNDU2"}', `{"token": "${'*'.repeat(16)}"}`],
    ['AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', `AWS_SECRET_ACCESS_KEY=${'*'.repeat(40)}`],
    ['x-api-key: ' + A(30), 'x-api-key: ' + '*'.repeat(30)],
    ['Authorization: Bearer ' + A(30), 'Authorization: Bearer ' + '*'.repeat(30)],
    ['postgres://admin:S3cretPass99@db.example.com:5432/app', `postgres://admin:${'*'.repeat(12)}@db.example.com:5432/app`],
    // hex and UUID values are left alone in prose, but not when assigned to a secret-named variable
    ['secret = ' + 'ab12'.repeat(8), 'secret = ' + '*'.repeat(32)],
    ['session_token: 7c1e0000-0000-4000-8000-000000000001', 'session_token: ' + '*'.repeat(36)],
    ['ENCRYPTION_KEY=' + 'ab12'.repeat(8), 'ENCRYPTION_KEY=' + '*'.repeat(32)],
  ];
  for (const [input, want] of cases) assert.deepEqual(maskSecrets(input), { text: want, count: 1 }, input);
});
test('ordinary text is never masked: hashes, UUIDs, paths, URLs, prose and code', () => {
  const NOT = [
    'commit 3f2a9c1b7d4e5f60a1b2c3d4e5f60718293a4b5c fixed it', 'git show 3f2a9c1', 'sha256 ' + 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    'session 7c1e0000-0000-4000-8000-000000000001 started',
    '/Users/alex/Projects/demo-app/lib/mask.mjs', 'C:\\Users\\alex\\.claude\\projects\\C--Users-alex-app\\0fb0e58a.jsonl',
    'https://github.com/anthropics/claude-code/tree/main/docs', 'See sk-learn-pipeline-with-cross-validation-and-grid-search-demo for details',
    'const token = req.headers.authorization;', 'password = getPassword()', 'token: string', 'if (token == "abc12345") return',
    'apiKey = process.env.API_KEY_2', 'tokenizer = AutoTokenizer.from_pretrained("bert-base-uncased")',
    '{"token_count": 12345678}', 'secret_name: "my-db-credentials-v2"', 'max_tokens: 4096',
    'password: "your-password-here1"', 'sort_key: createdAt2024', 'primary_key = user_id_2',
    'Bearer authentication is used by the API', 'Authorization: Bearer ${TOKEN}', 'The token budget is 4000 tokens for this reply.',
    'sk-ant-', 'AKIA is the prefix', 'password: /run/secrets/db_password_1', 'key = value', 'Mình đã sửa lỗi 👋 trong lib/mask.mjs',
  ];
  for (const s of NOT) assert.deepEqual(maskSecrets(s), { text: s, count: 0 }, s);
});
test('masking is idempotent, keeps the length and counts every region', () => {
  const text = 'Mình dùng ' + KEYS.map(([, k]) => k).join(' và ') + '\npassword=hunter2hunter2\npostgres://admin:S3cretPass99@db.example.com/app\nxong 👋';
  const once = maskSecrets(text);
  assert.equal(once.text.length, text.length);
  assert.equal(once.count, KEYS.length + 2);
  assert.deepEqual(maskSecrets(once.text), { text: once.text, count: 0 });
  assert.equal(once.text.startsWith('Mình dùng '), true);
  assert.equal(once.text.endsWith('\nxong 👋'), true);
});
test('a value ends at & so the next query parameter is masked on its own', () => {
  const r = maskSecrets('?password=example123&api_key=' + A(20));
  assert.equal(r.text, '?password=example123&api_key=' + '*'.repeat(20));
  assert.equal(r.count, 1);
});
test('a value may contain $ but not start with it', () => {
  assert.equal(maskSecrets('DB_PASSWORD=Tr0ub$dor99xyz').text, 'DB_PASSWORD=' + '*'.repeat(14));
  for (const s of ['password=$DB_PASSWORD', 'password=${DB_PASSWORD}']) assert.deepEqual(maskSecrets(s), { text: s, count: 0 }, s);
});
test('a PGP private key block is masked whole, keeping line breaks', () => {
  const pgp = ['-----BEGIN PGP PRIVATE KEY BLOCK-----', A(64), A(64, 'xY7'), '-----END PGP PRIVATE KEY BLOCK-----'].join('\n');
  assert.equal(maskSecrets(`a\n${pgp}\nb`).text, `a\n${stars(pgp)}\nb`);
});
test('pathological input is handled in linear time', () => {
  for (const s of ['sk-'.repeat(20000) + 'x', 'a_token='.repeat(8000) + '(']) {
    const t0 = Date.now();
    assert.equal(maskSecrets(s).count, 0);
    assert.ok(Date.now() - t0 < 1000, `took ${Date.now() - t0} ms`);
  }
});

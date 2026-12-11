// What must never leave the laptop. Everything here errs on the side of dropping a file.

const SENSITIVE_PATHS = [
  /(^|\/)\.env($|\.|rc$)/i,
  /\.env$/i,
  /\.(pem|key|p12|pfx|p8|jks|keystore|ppk|asc|gpg|kdbx|mobileprovision)$/i,
  /(^|\/)id_(rsa|dsa|ecdsa|ed25519)/i,
  /(^|\/)\.(npmrc|pypirc|netrc|htpasswd|git-credentials)$/i,
  /(^|\/)\.(ssh|aws|gnupg|kube|docker)\//i,
  /(^|\/)[^/]*(secret|credential|service[-_]?account)[^/]*\.(json|ya?ml|toml|ini|txt|properties|xml)$/i,
  /\.(tfstate|tfvars)(\.backup)?$/i,
  /\.(sqlite3?|db|dump)$/i,
];

// Not secret, just useless for learning cards and expensive to send.
const NOISE_PATHS = [
  /(^|\/)(node_modules|dist|build|out|coverage|vendor|\.next|__pycache__)\//i,
  /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|poetry\.lock|Cargo\.lock|composer\.lock)$/i,
  /\.(min\.js|min\.css|map|snap|svg|csv)$/i,
];

const SECRET_PATTERNS = [
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY( BLOCK)?-----/],
  ['AWS access key', /\b(AKIA|ASIA)[0-9A-Z]{16}\b/],
  ['GitHub token', /\b(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})/],
  ['AI provider key', /\bsk-[A-Za-z0-9_-]{20,}/],
  ['Groq API key', /\bgsk_[A-Za-z0-9]{20,}/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}/],
  ['Slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ['Stripe key', /\b[sr]k_(live|test)_[A-Za-z0-9]{16,}/],
  ['JSON web token', /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
  ['password in a URL', /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@'"]+:[^\s/@'"${}]{3,}@/i],
  ['bearer token', /\bBearer\s+[A-Za-z0-9._~+/-]{20,}/],
  // C and Arduino habits: #define WIFI_PASS "..."  /  const char *pass = "..."  /  WiFi.begin("ssid", "...")
  ['Wi-Fi or device password', /#\s*define\s+\w*(pass|pwd|psk|secret|token|api_?key)\w*\s+"[^"\n]{4,}"/i],
  ['Wi-Fi or device password', /(pass|pwd|psk)\b(\[\w*\])?\s*=\s*"[^"\n]{4,}"/i],
  ['Wi-Fi or device password', /\bWiFi\.begin\s*\(\s*"[^"\n]*"\s*,\s*"[^"\n]+"/],
  // password = "..."  /  "api_key": '...'
  ['hard-coded credential', /(passw(or)?d|passwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|credential)[\w-]*["'`]?\s*(:|=|=>)\s*(["'`])(?:(?!\4)[^\n]){8,}\4/i],
  // PASSWORD=abc123...  (unquoted, as in env and YAML files; needs a digit to look like a value)
  ['hard-coded credential', /^[+\- ]?\s*(export\s+)?[\w-]*(passw(or)?d|secret|token|api[_-]?key|access[_-]?key)[\w-]*\s*[:=]\s*(?=[^\s]*\d)[A-Za-z0-9_+/=!@#%^&*-]{8,}\s*$/im],
];

/** Why a file is excluded by its path alone, or null if the path is fine. */
export function pathProblem(path) {
  const p = path.replaceAll('\\', '/');
  if (SENSITIVE_PATHS.some((re) => re.test(p))) return 'sensitive file';
  if (NOISE_PATHS.some((re) => re.test(p))) return 'generated or lock file';
  return null;
}

/** The kind of secret found in the text, or null. Never returns the secret itself. */
export function findSecret(text) {
  return SECRET_PATTERNS.find(([, re]) => re.test(text))?.[0] ?? null;
}

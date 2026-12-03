// cfgtest/lint_fmt.cjs <repo> <eslint -f json file>: print what ESLint's CLI prints for the default (stylish) formatter
const [root, f] = process.argv.slice(2);
const results = JSON.parse(require('fs').readFileSync(f, 'utf8'));
const out = require(root + '/node_modules/eslint/lib/cli-engine/formatters/stylish')(results);
if (out) require('fs').writeSync(1, out + '\n');

/**
 * Every icon name written in the app must exist in the bundled icon set — an
 * unknown name renders as "?" on the device with no error anywhere. This scans
 * the source for icon names in the common spellings:
 *   <Icon name="x" …/>, name={'x'}, name={cond ? 'a' : 'b'}, icon: 'x', icon="x",
 * and the activity feed's ICON map.
 */
const fs = require('fs');
const path = require('path');

const glyphs = require('react-native-vector-icons/glyphmaps/MaterialCommunityIcons.json');

const SRC = path.resolve(__dirname, '../../..');

function sourceFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'test') continue;
      out.push(...sourceFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function iconNamesIn(text) {
  const names = [];
  const quoted = /['"]([a-z0-9]+(?:-[a-z0-9]+)*)['"]/g;
  const take = chunk => {
    for (const m of chunk.matchAll(quoted)) names.push(m[1]);
  };
  // <Icon name="x"> / <Icon name={...}>: only the RESULT strings of an
  // expression (the whole literal, or after `?` / `:`), not a comparison.
  for (const m of text.matchAll(/<Icon\b[^>]*?\bname=(\{[^}]*\}|"[^"]*"|'[^']*')/g)) {
    const attr = m[1];
    if (!attr.startsWith('{')) take(attr);
    else for (const r of attr.matchAll(/(?:^\{|\?|:)\s*(['"][a-z0-9-]+['"])/g)) take(r[1]);
  }
  // icon: 'x'  /  icon="x"  /  icon={'x'}  (the field-label map's `icon: 'icon'` is a word, not an icon)
  for (const m of text.matchAll(/\bicon(?::\s*|=\{?\s*)(['"][a-z0-9-]+['"])/g)) {
    if (m[1].slice(1, -1) !== 'icon') take(m[1]);
  }
  // The activity feed ICON map.
  const map = /const ICON:[^{]*\{([\s\S]*?)\n\};/.exec(text);
  if (map) for (const m of map[1].matchAll(/:\s*('[a-z0-9-]+')/g)) take(m[1]);
  return names;
}

describe('icon names', () => {
  it('every icon name used in src exists in MaterialCommunityIcons', () => {
    const missing = [];
    for (const file of sourceFiles(SRC)) {
      const text = fs.readFileSync(file, 'utf8');
      for (const name of iconNamesIn(text)) {
        if (!(name in glyphs)) missing.push(`${path.relative(SRC, file)}: ${name}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('the scanner finds icon names (guards against a silently empty scan)', () => {
    const sample = `<Icon name="plus" size={18} /><Icon name={m === 'sms' ? 'cash' : 'receipt'} />\n{ icon: 'check' }`;
    expect(iconNamesIn(sample).sort()).toEqual(['cash', 'check', 'plus', 'receipt']);
  });
});

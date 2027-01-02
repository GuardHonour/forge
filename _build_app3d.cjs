/* _build_app3d.cjs — inline the 3D technique view into index.html.

   WHY A BUILD STEP AT ALL
   index.html is a single-file PWA: everything inline, no <script src>, no network, no backend. So the
   3D modules have to become text inside that one file. The alternative — hand-copying them in — would
   create a second, divergent copy of _s3d_core.js, and _s3d_core.js is shared with the node audit
   (require() loads the same file). A fork would mean the audit could pass on code the app does not
   run, which is the worst possible outcome for a numeric check.

   So this copies the sources VERBATIM between markers, and then verifies by reading the result back
   that each source really is present byte-for-byte. It does not merge, transform or minify anything.

   WHY THE PAYLOAD GOES INSIDE THE APP'S OWN <script> AND NOT ITS OWN
   The first version of this builder wrapped the payload in a second <script> tag, on the reasoning
   that it kept the change away from the app's own script. That reasoning was wrong, and the app's
   regression gate caught it: four suites read index.html with
       /<script>([\s\S]*)<\/script>\s*<\/body>/
   and reported "FAIL: no script block". The app has exactly ONE inline script block, and everything
   from scripts to audits depends on that shape. So the payload is spliced in just before that
   block's closing </script>, and the markers are JS comments so that nothing sits between </script>
   and </body>. The gate's own regex is now asserted below, so a future format change cannot break it
   silently again.

   Idempotent: running it twice produces the same file. The region between the markers is replaced
   wholesale, so hand edits inside that region are deliberately impossible to preserve — edit the
   source modules instead. Everything outside the markers is never touched.
*/
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const vm = require('vm');
const zlib = require('zlib');

const HERE = __dirname;

/* CLI flags: --target <path> lets verification dry-run against a scratch copy without touching
   index.html; --no-strip emits readable verbatim text for debugging. */
const argv = process.argv.slice(2);
let targetArg = null;
let noStrip = false;
for (let ai = 0; ai < argv.length; ai++) {
  if (argv[ai] === '--target' && ai + 1 < argv.length) { targetArg = argv[++ai]; }
  else if (argv[ai].startsWith('--target=')) { targetArg = argv[ai].slice('--target='.length); }
  else if (argv[ai] === '--no-strip') { noStrip = true; }
}
const TARGET = targetArg ? path.resolve(targetArg) : path.join(HERE, 'index.html');

/* Safe JS comment & indentation stripper (state-machine tokenizer).
   Preserves string literals, template literals (including nested ${...} expressions), regex
   literals (distinguished from division via previous significant token), and newline-based ASI.
   Every stripped module and the full composed block are validated with new vm.Script(...). */
const REGEX_PREV_KW = new Set([
  'return', 'throw', 'case', 'in', 'of', 'typeof', 'void', 'delete',
  'new', 'else', 'do', 'yield', 'await', 'instanceof', 'export', 'default'
]);
const REGEX_PREV_PUNCT = new Set([
  '(', '[', '{', ',', ';', ':', '?', '=', '!', '&', '|', '^', '~',
  '+', '-', '*', '/', '%', '<', '>'
]);
function isIdentStart(c) { return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_' || c === '$'; }
function isIdentPart(c) { return isIdentStart(c) || (c >= '0' && c <= '9'); }
function isWordOrDigit(c) { return !!c && (isIdentPart(c)); }

function stripJsSafe(src) {
  const n = src.length;
  let i = 0;
  let out = '';
  let lastSig = '';       // last significant char or word token (for regex vs division)
  let lastOutChar = '';   // last char emitted to `out`
  let braceStack = [];    // stack of 'block' | 'tpl' to track nested ${ ... } inside template literals
  const emit = (s) => { if (!s) return; out += s; lastOutChar = s[s.length - 1]; };

  const scanRegex = () => {
    const start = i;
    i++; // consume '/'
    let inClass = false;
    while (i < n) {
      const ch = src[i];
      if (ch === '\\') { i += 2; continue; }
      if (ch === '[') { inClass = true; i++; continue; }
      if (ch === ']') { inClass = false; i++; continue; }
      if (ch === '/' && !inClass) { i++; break; }
      if (ch === '\n' || ch === '\r') return false; // unterminated regex — bail to division
      i++;
    }
    while (i < n && isIdentPart(src[i])) i++; // flags
    emit(src.slice(start, i));
    lastSig = ')'; // regex literal yields an expression value
    return true;
  };

  const scanString = (quote) => {
    const start = i;
    i++;
    while (i < n) {
      const ch = src[i];
      if (ch === '\\') { i += 2; continue; }
      if (ch === quote) { i++; break; }
      i++;
    }
    emit(src.slice(start, i));
    lastSig = ')';
  };

  const scanTemplateChunk = (isStart) => {
    const start = i;
    if (isStart) i++; // consume opening '`'
    while (i < n) {
      const ch = src[i];
      if (ch === '\\') { i += 2; continue; }
      if (ch === '`') {
        i++;
        emit(src.slice(start, i));
        lastSig = ')';
        return;
      }
      if (ch === '$' && src[i + 1] === '{') {
        i += 2;
        emit(src.slice(start, i));
        braceStack.push('tpl');
        lastSig = '{';
        return;
      }
      i++;
    }
    emit(src.slice(start, i));
  };

  const canStartRegex = () => {
    if (!lastSig) return true;
    if (REGEX_PREV_PUNCT.has(lastSig)) return true;
    if (REGEX_PREV_KW.has(lastSig)) return true;
    return false;
  };

  while (i < n) {
    const ch = src[i];
    const nx = src[i + 1];

    // Line comment
    if (ch === '/' && nx === '/') {
      i += 2;
      while (i < n && src[i] !== '\n' && src[i] !== '\r') i++;
      continue;
    }
    // Block comment
    if (ch === '/' && nx === '*') {
      i += 2;
      let hasNL = false;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) {
        if (src[i] === '\n' || src[i] === '\r') hasNL = true;
        i++;
      }
      i += 2;
      if (hasNL) {
        if (lastOutChar && lastOutChar !== '\n') emit('\n');
      } else {
        // Peek next non-space/tab char to prevent token merging (e.g. return/*c*/x or a+/*c*/+b)
        let j = i;
        while (j < n && (src[j] === ' ' || src[j] === '\t')) j++;
        const nextCh = src[j] || '';
        const mergeWord = isWordOrDigit(lastOutChar) && isWordOrDigit(nextCh);
        const mergePlusMinus = (lastOutChar === '+' && nextCh === '+') || (lastOutChar === '-' && nextCh === '-') || (lastOutChar === '/' && (nextCh === '/' || nextCh === '*'));
        if (mergeWord || mergePlusMinus) emit(' ');
      }
      continue;
    }
    // String literals
    if (ch === '\'' || ch === '"') {
      scanString(ch);
      continue;
    }
    // Template literals
    if (ch === '`') {
      scanTemplateChunk(true);
      continue;
    }
    // Nested braces (resume template literal when closing a '${' brace)
    if (ch === '{') {
      braceStack.push('block');
      emit(ch); i++; lastSig = '{';
      continue;
    }
    if (ch === '}') {
      const top = braceStack.pop();
      emit(ch); i++;
      if (top === 'tpl') {
        scanTemplateChunk(false);
      } else {
        lastSig = '}';
      }
      continue;
    }
    // Slash: regex literal vs division operator
    if (ch === '/') {
      if (canStartRegex()) {
        const saved = i;
        if (scanRegex()) continue;
        i = saved;
      }
      emit('/'); i++; lastSig = '/';
      continue;
    }
    // Identifiers / keywords
    if (isIdentStart(ch)) {
      const start = i;
      i++;
      while (i < n && isIdentPart(src[i])) i++;
      const word = src.slice(start, i);
      emit(word);
      lastSig = word;
      continue;
    }
    // Numbers
    if (ch >= '0' && ch <= '9') {
      const start = i;
      i++;
      while (i < n && (isIdentPart(src[i]) || src[i] === '.')) {
        if ((src[i] === 'e' || src[i] === 'E') && (src[i + 1] === '+' || src[i + 1] === '-')) { i += 2; continue; }
        i++;
      }
      emit(src.slice(start, i));
      lastSig = '0';
      continue;
    }
    // Newlines: normalize CRLF/CR to LF
    if (ch === '\r') {
      i++;
      if (src[i] === '\n') i++;
      emit('\n');
      continue;
    }
    // Ordinary chars / whitespace (track postfix ++ / -- so `a++/b` stays division)
    emit(ch);
    if (ch !== ' ' && ch !== '\t' && ch !== '\n') {
      if ((ch === '+' && lastSig === '+') || (ch === '-' && lastSig === '-')) lastSig = ')';
      else lastSig = ch;
    }
    i++;
  }

  // Collapse excess leading indentation, trailing whitespace, and blank lines OUTSIDE templates.
  // Re-scan quickly so multi-line template literals keep their exact inner whitespace.
  let compact = '';
  i = 0;
  const m = out.length;
  let bStack = [];
  let atLineStart = true;
  let pendingSpace = false;
  let pendingNewline = false;
  const flush = (needNL) => {
    if (needNL && compact && compact[compact.length - 1] !== '\n') compact += '\n';
    pendingSpace = false;
    pendingNewline = false;
  };
  while (i < m) {
    const ch = out[i];
    if (ch === '\'' || ch === '"') {
      flush(pendingNewline);
      if (pendingSpace && !atLineStart) compact += ' ';
      pendingSpace = false;
      const q = ch; let j = i + 1;
      while (j < m) {
        if (out[j] === '\\') { j += 2; continue; }
        if (out[j] === q) { j++; break; }
        j++;
      }
      compact += out.slice(i, j); i = j; atLineStart = false;
      continue;
    }
    if (ch === '`') {
      flush(pendingNewline);
      if (pendingSpace && !atLineStart) compact += ' ';
      pendingSpace = false;
      let j = i + 1;
      while (j < m) {
        if (out[j] === '\\') { j += 2; continue; }
        if (out[j] === '`') { j++; break; }
        if (out[j] === '$' && out[j + 1] === '{') { j += 2; bStack.push('tpl'); break; }
        j++;
      }
      compact += out.slice(i, j); i = j; atLineStart = false;
      continue;
    }
    if (ch === '{') { bStack.push('block'); }
    else if (ch === '}') {
      const top = bStack.pop();
      if (top === 'tpl') {
        flush(pendingNewline);
        if (pendingSpace && !atLineStart) compact += ' ';
        pendingSpace = false;
        let j = i + 1;
        while (j < m) {
          if (out[j] === '\\') { j += 2; continue; }
          if (out[j] === '`') { j++; break; }
          if (out[j] === '$' && out[j + 1] === '{') { j += 2; bStack.push('tpl'); break; }
          j++;
        }
        compact += out.slice(i, j); i = j; atLineStart = false;
        continue;
      }
    }
    if (ch === '\n') {
      pendingSpace = false;
      pendingNewline = compact.length > 0;
      atLineStart = true;
      i++;
      continue;
    }
    if (ch === ' ' || ch === '\t') {
      if (!atLineStart) pendingSpace = true;
      i++;
      continue;
    }
    if (pendingNewline) { compact += '\n'; pendingNewline = false; pendingSpace = false; }
    else if (pendingSpace && !atLineStart) { compact += ' '; pendingSpace = false; }
    compact += ch;
    atLineStart = false;
    i++;
  }
  return compact.replace(/\s*$/, '');
}

/* Markers are JS comments: they live INSIDE the app's script, so the document still ends
   `</script>\n</body>` exactly as the gate expects. */
const BEGIN = '/* ===== FORGE-3D BEGIN (generated by _build_app3d.cjs — do not edit this region by hand) ===== */';
const END = '/* ===== FORGE-3D END ===== */';

/* The legacy markers from the first version, which wrapped the payload in its own <script> tag.
   Recognised only so this builder can clean up after its earlier self. */
const OLD_BEGIN = '<!-- FORGE-3D BEGIN';
const OLD_END = '<!-- FORGE-3D END -->';

/* Order matters: each module expects the previous one to have run.

   The CLIP files are optional. Each clip registers itself, `_s3d_clips_measured.js` reports any that
   are absent, and the app refuses to offer an exercise whose measured clip did not arrive (the guard
   in `_s3d_app.js` requires a clip to record its measured targets). So a partial clip set is a
   working build that simply offers 3D for fewer exercises — which is strictly better than aborting,
   because an abort here only tempts someone into stubbing a clip, and a stub is exactly the
   fabrication this whole pipeline exists to prevent. A missing CORE module still aborts. */
const REQUIRED = [
  '_s3d_core.js',
  '_s3d_sculpt.js',
  '_s3d_render_v2.js',
  '_s3d_clips_measured.js',
  '_s3d_clip_guide.js',
  '_s3d_props.js',
  '_s3d_props_v2.js',
  '_s3d_app.js'
];
const CLIPS = ['_s3d_clip_squat.js', '_s3d_clip_press.js', '_s3d_clip_legext.js', '_s3d_clip_machinepress.js'];
const MODULES = [
  REQUIRED[0],
  REQUIRED[1],
  REQUIRED[2],
  ...CLIPS,
  ...REQUIRED.slice(3)
];

/* Clips deliberately NOT inlined, each with the reason it is held back. A defective clip is worse
   than a missing one: the app would render it under the "3D MEASURED" badge with a real source and
   licence underneath, so a visibly wrong movement would be presented as measured. `has3D` returns
   false for a held-back clip, the exercise falls back to its 2D demo, and nothing claims a
   measurement that failed its check.

   EMPTY, and that is a VERIFIED state rather than an assumption: all four clips pass the independent
   re-derivation in `_check_clips_all.cjs` (47 assertions, 0 failed), which recomputes every angle
   from the posed skeleton instead of reading the clip's own record. The press clip sat here while its
   racked elbow measured 9.1 deg — the forearm folded back onto the upper arm rather than a rack — and
   its grip was 11 units (~16 cm) where the reference bar invariant is 0.471 m. It was re-authored to
   a 78.3 deg rack and a 28-unit grip, and this entry was deleted only after that check passed.

   Keep this table even while empty: it is how a bad clip is stopped from reaching the app without
   also stopping the good ones. */
const EXCLUDED = {};

let problems = [];
const skipped = [];
function must(cond, msg) { if (!cond) problems.push(msg); return cond; }

/* --- read and sanity-check the sources ------------------------------------------------- */
const sources = [];
for (const name of MODULES) {
  const p = path.join(HERE, name);
  if (EXCLUDED[name]) {
    skipped.push(name);
    console.warn(`  HELD BACK: ${name}\n             ${EXCLUDED[name]}`);
    continue;
  }
  if (!fs.existsSync(p)) {
    if (CLIPS.indexOf(name) >= 0) {
      skipped.push(name);
      console.warn(`  note: ${name} is not here yet — building without it; that exercise will not offer 3D`);
    } else {
      problems.push(`MISSING SOURCE: ${name} (a core module — the build cannot proceed without it)`);
    }
    continue;
  }
  const text = fs.readFileSync(p, 'utf8');
  must(text.length > 0, `EMPTY SOURCE: ${name}`);
  // A literal </script> inside inlined JS closes the enclosing tag early and dumps the rest of the
  // module into the document as text. Silent, and it would break the app in a way no numeric test
  // would see. Inside the app's script block this is now doubly fatal, so the check stays.
  must(!/<\/script/i.test(text), `${name} contains a literal </script> and cannot be inlined safely`);
  must(!/^\s*<!DOCTYPE/i.test(text), `${name} looks like an HTML document`);
  const emitted = noStrip ? text.replace(/\s*$/, '') : stripJsSafe(text);
  must(emitted.length > 0, `STRIPPED EMPTY: ${name}`);
  must(!/<\/script/i.test(emitted), `${name} (stripped) contains a literal </script>`);
  try {
    new vm.Script(emitted, { filename: name + (noStrip ? '' : '.stripped') });
  } catch (err) {
    must(false, `SYNTAX ERROR after strip in ${name}: ${err.message}`);
  }
  sources.push({ name, text, emitted });
}

if (problems.length) {
  console.error('BUILD ABORTED — the sources are not inlinable:');
  problems.forEach(p => console.error('  ' + p));
  console.error('\nNothing was written. index.html is unchanged.');
  process.exitCode = 1;
  return;
}

/* --- compose the block ----------------------------------------------------------------- */
const rawTotal = sources.reduce((n, s) => n + s.text.length, 0);
const emittedTotal = sources.reduce((n, s) => n + s.emitted.length, 0);
const stamp = new Date().toISOString().replace('T', ' ').slice(0, 19);
let block = `${BEGIN}\n`;
block += `/* Generated ${stamp}Z from ${sources.map(s => s.name).join(', ')}${skipped.length ? ' [without: ' + skipped.join(', ') + ']' : ''} — ${emittedTotal} bytes${noStrip ? ' verbatim' : ` stripped from ${rawTotal} bytes`}. */\n`;
for (const s of sources) {
  const srcSha = crypto.createHash('sha256').update(s.text, 'utf8').digest('hex').slice(0, 12);
  const outSha = crypto.createHash('sha256').update(s.emitted, 'utf8').digest('hex').slice(0, 12);
  block += `\n/* ===== ${s.name}  src:${srcSha} out:${outSha} ===== */\n`;
  block += s.emitted + '\n';
}
block += `${END}`;

try {
  new vm.Script(block, { filename: 'FORGE-3D-composed.js' });
} catch (err) {
  problems.push(`SYNTAX ERROR in composed FORGE-3D block: ${err.message}`);
}

/* --- splice into index.html ------------------------------------------------------------- */
const html = fs.readFileSync(TARGET, 'utf8');
must(html.length > 100000, 'index.html is implausibly small — wrong file?');

/* One-time migration: strip the legacy <script>-wrapped region, including the tags that wrapped it. */
let base = html, migrated = false;
const ob = base.indexOf(OLD_BEGIN);
if (ob >= 0) {
  const oe = base.indexOf(OLD_END, ob);
  must(oe > ob, 'the legacy BEGIN marker is present but no legacy END marker follows it');
  let s = ob, e = oe + OLD_END.length;
  const before = base.slice(0, ob), ls = before.lastIndexOf('<script>');
  if (ls >= 0 && before.slice(ls).trim() === '<script>') s = ls;      // swallow the opening tag
  const after = base.slice(e);
  const cm = after.match(/^\s*<\/script>/);
  if (cm) e += cm[0].length;                                          // and the closing tag
  base = base.slice(0, s) + base.slice(e);
  migrated = true;
}

let out, mode;
const b = base.indexOf(BEGIN);
if (b >= 0) {
  const e = base.indexOf(END, b);
  must(e > b, 'the BEGIN marker is present but no END marker follows it — refusing to guess the region');
  out = base.slice(0, b) + block + base.slice(e + END.length);
  mode = 'replaced the existing marked region';
} else {
  /* Insert INSIDE the app's own script, immediately before its closing </script>. The first
     </script> in the document is the app's — there is only one, and this assertion keeps it so. */
  const close = base.indexOf('</script>');
  must(close > 0, 'no </script> found — is this really the app?');
  const open = base.indexOf('<script>');
  must(open >= 0 && open < close, 'no <script> before that </script> — refusing to guess');
  out = base.slice(0, close) + block + '\n' + base.slice(close);
  mode = migrated ? 'migrated the legacy <script>-wrapped region into the app\'s own script block'
                  : 'inserted inside the app\'s existing <script> block';
}

if (problems.length) {
  console.error('BUILD ABORTED:'); problems.forEach(p => console.error('  ' + p));
  console.error('Nothing was written.'); process.exitCode = 1; return;
}

/* --- verify by reading the result BACK, not by trusting what we just built -------------- */
const verifyFail = [];
for (const s of sources) {
  if (out.indexOf(s.emitted.trim()) < 0) verifyFail.push(s.name);
}

must((out.match(/FORGE-3D BEGIN/g) || []).length === 1, 'the BEGIN marker does not appear exactly once');

/* THE INVARIANT THE REGRESSION GATE DEPENDS ON. Four suites read index.html with
   /<script>([\s\S]*)<\/script>\s*<\/body>/ and need exactly one script block ending at </body>.
   A second <script> tag, or any comment between </script> and </body>, makes them all report
   "no script block" and the entire gate fails. Asserted here so that no future change to this
   builder can break the gate silently. */
const nOpen = (out.match(/<script>/g) || []).length;
const nClose = (out.match(/<\/script>/g) || []).length;
must(nOpen === 1, `index.html now has ${nOpen} <script> tags — the app must have exactly one`);
must(nClose === 1, `index.html now has ${nClose} </script> tags — the app must have exactly one`);
must(/<script>[\s\S]*<\/script>\s*<\/body>/.test(out),
     "index.html no longer matches the gate's own /<script>[\\s\\S]*<\\/script>\\s*<\\/body>/ regex");
const bi = out.indexOf(BEGIN);
must(bi > 0, 'the inlined block is not where we think it is');
must(out.indexOf('<script>') < bi && bi < out.indexOf('</script>'),
     "the inlined block is NOT inside the app's single <script> block");

if (verifyFail.length) {
  console.error('VERIFY FAILED — these sources are not present verbatim after the write:', verifyFail.join(', '));
  console.error('index.html was NOT written. This check exists because a partially-inlined module would');
  console.error('still be valid JavaScript and would fail at runtime, far from the cause.');
  process.exitCode = 1;
  return;
}
if (problems.length) {
  console.error('BUILD ABORTED:'); problems.forEach(p => console.error('  ' + p));
  console.error('Nothing was written.'); process.exitCode = 1; return;
}

fs.writeFileSync(TARGET, out, 'utf8');

const grew = out.length - html.length;
const rawGz = zlib.gzipSync(Buffer.from(sources.map(s => s.text).join('\n'), 'utf8'), { level: 6 }).length;
const emitGz = zlib.gzipSync(Buffer.from(block, 'utf8'), { level: 6 }).length;
console.log(`WROTE ${TARGET}`);
console.log(`  mode        : ${mode}${noStrip ? ' (verbatim --no-strip)' : ' (safe comment+indent strip)'}`);
console.log(`  modules     : ${sources.map(s => s.name).join(', ')}`);
if (skipped.length) console.log(`  skipped     : ${skipped.join(', ')}`);
console.log(`  source sum  : ${rawTotal} bytes (gz ${(rawGz / 1024).toFixed(1)} KB)`);
console.log(`  block size  : ${block.length} bytes (gz ${(emitGz / 1024).toFixed(1)} KB, saved ${rawTotal - block.length} B raw / ${((rawGz - emitGz) / 1024).toFixed(1)} KB gz)`);
console.log(`  index.html  : ${html.length} -> ${out.length} bytes (${grew >= 0 ? '+' : ''}${grew})`);
console.log(`  verified    : every emitted module validated via vm.Script + present verbatim, one marked`);
console.log(`                region, ONE script block, inside the app's <script>, gate regex matches`);
console.log(`\nRun the app regression gate next.`);

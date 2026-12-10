"""Repair text that was UTF-8, decoded as cp1252, then re-encoded as UTF-8.

The v1 blog HTML was round-tripped through that mistake, corrupting 292
characters across 11 files (em dashes, middots, left arrows, check marks,
curly quotes). This reverses it.

Why not plain cp1252: the codec leaves five bytes undefined
(0x81 0x8D 0x8F 0x90 0x9D), but the tool that caused the damage passed them
through as the identically-numbered control characters -- which is how U+2190
(left arrow, bytes E2 86 90) became 'â' + '†' + '\u0090'. Strict cp1252
cannot round-trip that, so a lenient variant is used in both directions.

A pass is only committed if the whole string survives the round trip, so
correctly-encoded text -- including legitimate accented characters -- is left
untouched. Idempotent: safe to run on already-clean input.
"""
import sys

# The five bytes cp1252 leaves undefined, mapped to the control characters the
# corrupting tool actually produced.
_UNDEFINED = {0x81: '\u0081', 0x8D: '\u008d', 0x8F: '\u008f',
              0x90: '\u0090', 0x9D: '\u009d'}
_DEC = {b: c for b, c in _UNDEFINED.items()}
_ENC = {c: b for b, c in _UNDEFINED.items()}


def _lenient_encode(s: str) -> bytes:
    out = bytearray()
    for ch in s:
        if ch in _ENC:
            out.append(_ENC[ch])
        else:
            out.extend(ch.encode('cp1252', errors='strict'))
    return bytes(out)


def _lenient_decode(data: bytes) -> str:
    out = []
    for b in data:
        if b in _DEC:
            out.append(_DEC[b])
        else:
            out.append(bytes([b]).decode('cp1252', errors='strict'))
    return ''.join(out)


def repair_once(s: str) -> str:
    try:
        return _lenient_encode(s).decode('utf-8', errors='strict')
    except (UnicodeEncodeError, UnicodeDecodeError):
        return s


def repair(s: str, max_passes: int = 3) -> str:
    for _ in range(max_passes):
        nxt = repair_once(s)
        if nxt == s:
            return s
        s = nxt
    return s


def _corrupt(s: str) -> str:
    """Reproduce the original mistake, to build test vectors by construction."""
    return _lenient_decode(s.encode('utf-8'))


if __name__ == '__main__':
    ok = True
    originals = ['—', '–', '·', '←', '✓', '’',
                 '“', '”', '…', ' ', '→',
                 '← all posts',
                 'Yavin — a “cognitive” editor · v1.2',
                 'Build log · Yavin v1.2.0 — 5 min read']
    for original in originals:
        got = repair(_corrupt(original))
        good = got == original
        ok = ok and good
        print(f'{"OK  " if good else "FAIL"} {_corrupt(original)!r} -> {got!r}')

    print()
    for clean in ['— clean · fine ✓', 'plain ascii', 'café',
                  'naïve résumé', '← all posts',
                  'Mesra', '<p>plain html</p>']:
        got = repair(clean)
        good = got == clean
        ok = ok and good
        print(f'{"OK  " if good else "FAIL"} idempotent: {clean!r}')

    print()
    print('ALL PASS' if ok else 'FAILURES PRESENT')
    sys.exit(0 if ok else 1)

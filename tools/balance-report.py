# Compare two tools/balance.cjs runs: python tools/balance-report.py before.json after.json
import json, collections, sys
def load(fn):
    d = json.load(open(fn))
    rr = d['rr']; ids = list(d['stats'])
    W = collections.Counter(); G = collections.Counter(); how = collections.defaultdict(collections.Counter)
    M = collections.defaultdict(lambda: [0, 0])
    for r in rr:
        for i, f in enumerate([r['A'], r['D']]):
            o = [r['A'], r['D']][1 - i]
            G[f] += 1; M[(f, o)][1] += 1
            if r['winner'] == f: W[f] += 1; how[f][r['how']] += 1; M[(f, o)][0] += 1
    return d, ids, W, G, how, M
b = load(sys.argv[1]); a = load(sys.argv[2])
ids = b[1]
print('%-7s %8s %8s   %s' % ('', 'before', 'after', 'after: wins by'))
for f in sorted(ids, key=lambda f: -a[2][f] / a[3][f]):
    print('%-7s %7.1f%% %7.1f%%   %s' % (f, 100 * b[2][f] / b[3][f], 100 * a[2][f] / a[3][f], dict(a[4][f])))
M = a[5]
print('\nafter: matchup win% (row vs column)')
print('        ' + ' '.join(x[:6].rjust(6) for x in ids))
for x in ids:
    print(x.ljust(8) + ' '.join(('  -   ' if x == y else '%5.0f%%' % (100 * M[(x, y)][0] / M[(x, y)][1])) for y in ids))
d = a[0]
print('\nafter: durability')
for i in ids: print('  %-7s' % i, d['defence'][i])
print('after: pressure5s / chainTaps')
for i in ids: print('  %-7s' % i, d['offence'][i]['pressure5s'], d['offence'][i]['chainTaps'])

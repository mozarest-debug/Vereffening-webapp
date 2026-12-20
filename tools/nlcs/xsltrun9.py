import json, subprocess, sys, re
from lxml import etree
def run(xsl_path, job_path, out_path):
    s = open(xsl_path, encoding='utf-8').read()
    i = s.index('<msxsl:script'); j = s.index('</msxsl:script>')
    code = s[s.index('<![CDATA[', i) + 9: s.rindex(']]>', i, j)]
    uri = re.search(r'xmlns:js="([^"]*)"', s).group(1)
    def call(fn):
        def f(ctx, *args):
            a = []
            for x in args:
                if isinstance(x, list): x = ''.join(e if isinstance(e, str) else etree.tostring(e, method='text', encoding='unicode') for e in x)
                a.append(x if isinstance(x, (int, float)) else str(x))
            r = subprocess.run(['node', '' + __import__('os').path.join(__import__('os').path.dirname(__import__('os').path.abspath(__file__)), 'brug9.js') + ''], input=json.dumps({'code': code, 'fn': fn, 'args': a}).encode('utf-8'), capture_output=True)
            if r.returncode: raise RuntimeError(r.stderr.decode()[-3000:])
            return r.stdout.decode('utf-8')
        return f
    ns = etree.FunctionNamespace(uri)
    for fn in set(re.findall(r'js:(\w+)\(', s)): ns[fn] = call(fn)
    tr = etree.XSLT(etree.XML(s.encode('utf-8')))
    res = tr(etree.parse(job_path))
    for e in tr.error_log: print('XSLT:', e)
    out = bytes(res); open(out_path, 'wb').write(out); return out
if __name__ == '__main__':
    out = run(sys.argv[1], sys.argv[2], sys.argv[3]); print(len(out), 'bytes ->', sys.argv[3])

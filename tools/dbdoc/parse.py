"""Flyway DDL(V*.sql)을 읽어 테이블·컬럼·인덱스 목록을 만든다."""
import glob, os, re
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
MIG = os.path.join(ROOT, 'backend/src/main/resources/db/migration')

def strip_comment(line):
    m = re.match(r'^(.*?)--\s?(.*)$', line)
    return (m.group(1), m.group(2).strip()) if m else (line, '')

def parse():
    tables, order, indexes = {}, [], []
    for f in sorted(glob.glob(os.path.join(MIG, 'V*.sql')), key=lambda p: int(re.search(r'V(\d+)__', p).group(1))):
        ver = re.search(r'(V\d+)__', f).group(1)
        lines = open(f, encoding='utf-8').read().split('\n')
        i = 0
        while i < len(lines):
            ln = lines[i]
            m = re.match(r'\s*CREATE TABLE (\w+)\s*\(', ln, re.I)
            if m:
                t = m.group(1); cols = []; pk = []; uq = []
                i += 1
                while not re.match(r'^\s*\);', lines[i]):
                    body, cm = strip_comment(lines[i]); body = body.strip().rstrip(',')
                    if body:
                        if re.match(r'(PRIMARY KEY|CONSTRAINT|UNIQUE)', body, re.I):
                            mm = re.search(r'PRIMARY KEY\s*\(([^)]+)\)', body, re.I)
                            if mm: pk += [c.strip() for c in mm.group(1).split(',')]
                            mm = re.search(r'UNIQUE\s*\(([^)]+)\)', body, re.I)
                            if mm: uq.append(mm.group(1).replace(' ', ''))
                        else:
                            cm2 = re.match(r'(\w+)\s+(.*)$', body)
                            name, rest = cm2.group(1), cm2.group(2)
                            typ = re.match(r'([a-z]+(?: precision| varying)?(?:\(\d+(?:,\s*\d+)?\))?(?: with time zone)?)', rest, re.I).group(1)
                            if 'GENERATED' in rest.upper(): typ += ' identity'
                            nn = 'NOT NULL' in rest.upper() or 'PRIMARY KEY' in rest.upper()
                            d = re.search(r'DEFAULT\s+(\'[^\']*\'|(?!AS\b)[\w.()]+)', rest, re.I)
                            if 'PRIMARY KEY' in rest.upper(): pk.append(name)
                            cols.append(dict(name=name, type=typ, nn=nn, default=d.group(1) if d else '', comment=cm, ver=ver))
                    i += 1
                tables[t] = dict(name=t, cols=cols, pk=pk, uq=uq, ver=ver); order.append(t)
            m = re.match(r'\s*ALTER TABLE (\w+) ADD COLUMN (\w+) (.*?);\s*(?:--\s*(.*))?$', ln, re.I)
            if m:
                t, name, rest, cm = m.groups()
                typ = re.match(r'([a-z]+(?:\(\d+\))?)', rest, re.I).group(1)
                d = re.search(r'DEFAULT\s+(\'[^\']*\'|[\w.]+)', rest, re.I)
                tables[t]['cols'].append(dict(name=name, type=typ, nn='NOT NULL' in rest.upper(), default=d.group(1) if d else '', comment=(cm or '').strip(), ver=ver))
            m = re.match(r'\s*CREATE (UNIQUE )?INDEX (\w+) ON (\w+)\s*\(([^)]+)\)', ln, re.I)
            if m:
                indexes.append(dict(name=m.group(2), table=m.group(3), cols=m.group(4).replace(' ', ''), unique=bool(m.group(1)), ver=ver))
            i += 1
    return tables, order, indexes

if __name__ == '__main__':
    t, o, ix = parse()
    for n in o:
        print(n, t[n]['pk'], t[n]['uq'])
        for c in t[n]['cols']:
            print('   ', c['name'], '|', c['type'], '|', 'NN' if c['nn'] else '', '|', c['default'], '|', c['comment'])
    print(ix)

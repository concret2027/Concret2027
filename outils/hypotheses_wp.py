"""Détail des hypothèses de premier tour de chaque sondage (datasets.sondages_t1_hyp), lu dans la liste de Wikipédia.

À quoi il sert : l'écart du dernier sondage avec la vague précédente du même institut ne compare que les hypothèses posées
dans les deux vagues (barometre/index.html). Le détail d'une vague se lit d'abord dans sa notice ou son rapport ; quand il
manque, cet outil le reprend du tableau « Sondages concernant le premier tour » de Wikipédia (une ligne par hypothèse).

Règle : un sondage n'est repris que si la moyenne de ses hypothèses redonne, pour chaque candidat, le score déjà publié
(datasets.sondages_t1, lu dans la notice ou le rapport) à 0,01 près, avec le même nombre d'hypothèses ; sinon il est écarté
et listé. Un sondage dont le détail est déjà connu n'est pas touché. Clé d'une hypothèse reprise : la liste de ses
candidats (« c:Arthaud+Attal+… ») ; la page rapproche deux hypothèses de même clé, ou de même liste de candidats.

  python3 outils/hypotheses_wp.py            compare
  python3 outils/hypotheses_wp.py --ecrire   écrit datasets.sondages_t1_hyp dans data.json
"""
import json, os, re, sys, urllib.parse, urllib.request
from collections import defaultdict

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
PAGE = "Liste_de_sondages_sur_l'élection_présidentielle_française_de_2027"
UA = {'User-Agent': 'Concret/1.0 (concret2027.fr)'}
MOIS = {'janvier': 1, 'février': 2, 'fevrier': 2, 'mars': 3, 'avril': 4, 'mai': 5, 'juin': 6, 'juillet': 7, 'août': 8, 'aout': 8,
        'septembre': 9, 'octobre': 10, 'novembre': 11, 'décembre': 12, 'decembre': 12}
INST = {'harris': 'Harris', 'toluna': 'Harris', 'ifop': 'Ifop', 'opinionway': 'OpinionWay', 'elabe': 'Elabe', 'yougov': 'YouGov',
        'cluster': 'Cluster17', 'odoxa': 'Odoxa', 'ipsos': 'Ipsos', 'verian': 'Verian', 'bva': 'BVA', 'csa': 'CSA', 'viavoice': 'Viavoice'}


def court(nom):
    """« [[Jean-Luc Mélenchon|Mélenchon]] » → « Mélenchon » ; « Dominique de Villepin » → « Villepin »."""
    m = re.search(r'\[\[([^|\]]+)\|([^\]]+)\]\]', nom) or re.search(r'\[\[([^\]]+)\]\]', nom)
    n = (m.group(2) if m and m.lastindex == 2 else m.group(1) if m else nom).strip()
    return {'de Villepin': 'Villepin'}.get(n, n)


def valeur(c):
    c = c.split('|')[-1] if '{{Infobox' in c else c
    c = re.sub(r"\{\{blanc\|([^}]*)\}\}", r'\1', c)
    c = re.sub(r"<[^>]+>|'''|''", ' ', c)
    m = re.match(r'\s*([<>]?\s*\d+(?:[,.]\d+)?)', c)
    if not m: return None
    v = m.group(1).replace('<', '').replace('>', '').replace(',', '.').strip()
    return float(v)


def lire():
    u = 'https://fr.wikipedia.org/w/index.php?title=' + urllib.parse.quote(PAGE) + '&action=raw'
    return urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=90).read().decode('utf-8')


def sondages(src):
    L = src.split('\n')
    a = next(i for i, l in enumerate(L) if re.match(r'^==\s*Sondages concernant le premier tour', l))
    b = next(i for i, l in enumerate(L) if i > a and re.match(r'^==[^=]', l))
    out, an, noms, cur, ligne = [], None, [], None, None
    for l in L[a:b]:
        m = re.match(r'^=+\s*(.*?)\s*=+$', l)
        if m:
            y = re.findall(r'(20\d\d)', m.group(1)); an = int(y[-1]) if y else an; continue
        if l.startswith('{|'): noms = []; continue
        if l.startswith('!'):
            ln = [x for x in re.findall(r'\[\[([^\]]+)\]\]', l) if not re.match(r'(Fichier|File|Image)\s*:', x)]
            if ln and 'Sondeur' not in l: noms.append(court('[[' + ln[0] + ']]'))
            elif 'Autres' in l: noms.append('Autres')
            continue
        if l.startswith('|-') or l.startswith('|}'):
            if ligne is not None and cur is not None: cur['hyp'].append(ligne)
            ligne = None
            if l.startswith('|}'): cur = None
            continue
        if not l.startswith('|'): continue
        c = l[1:]
        sm = re.search(r'Sondeur\|([^}]+)\}\}', c)
        if sm:  # nouveau sondage : sondeur, date, échantillon, puis les candidats
            k = sm.group(1).lower(); inst = next((v for kk, v in INST.items() if kk in k), sm.group(1))
            cur = {'institut': inst, 'hyp': [], 'date': None, 'ech': None, 'an': an, 'noms': list(noms)}; out.append(cur); ligne = []; cur['_etat'] = 'date'; continue
        if cur is None: continue
        if ligne is None: ligne = []
        if cur.get('_etat') == 'date':
            t = re.sub(r'rowspan="?\d+"?\s*\|', '', c).strip(); cur['date'] = t; cur['_etat'] = 'ech'; continue
        if cur.get('_etat') == 'ech':
            m = re.search(r'formatnum:(\d+)', c); cur['ech'] = m.group(1) if m else None; cur['_etat'] = None; continue
        if '{{Infobox' in c and '|' not in c.split('}}', 1)[-1]: continue  # cellule de couleur seule
        ligne.append(c)
    res, vus = [], {}
    for s in out:
        m = re.match(r'(?:\d+(?:er)?\s*(?:[a-zéû]+)?\s*[-–]\s*)?(\d+)(?:er)?\s+([a-zéû]+)(?:\s+(20\d\d))?', re.sub(r'rowspan="?\d+"?\s*\|', '', s['date'] or '').strip())
        if not m or m.group(2) not in MOIS or not s['an']: continue
        fin = '%04d-%02d-%02d' % (int(m.group(3) or s['an']), MOIS[m.group(2)], int(m.group(1)))
        hyps, noms = [], s['noms']
        for h in s['hyp']:
            sc = {}
            for i, c in enumerate(h):
                if i >= len(noms): break
                n = noms[i]
                if n == 'Autres':
                    for v, nm in re.findall(r'(\d+(?:[,.]\d+)?)\s*<br>\s*<small>[^\[]*\[\[[^|\]]+\|([^\]]+)\]\]', c):
                        sc[court('[[x|' + nm + ']]')] = float(v.replace(',', '.'))
                    continue
                v = valeur(c)
                if v is not None: sc[n] = v
            if sc: hyps.append(sc)
        k = (s['institut'], fin)
        if k in vus: vus[k]['hyp'].extend(hyps); continue  # un même sondage sur plusieurs lignes à sondeur répété
        vus[k] = {'institut': s['institut'], 'fin': fin, 'echantillon': s['ech'], 'hyp': hyps}; res.append(vus[k])
    return res


def main():
    ecrire = '--ecrire' in sys.argv
    D = json.load(open(os.path.join(ROOT, 'data.json'), encoding='utf-8')); ds = D['datasets']
    pub = defaultdict(dict)
    for r in ds['sondages_t1']: pub[(r['date'], r['institut'])][r['candidat']] = (float(r['score']), int(r['hypotheses']))
    connus = {(h['date'], h['institut']) for h in ds.get('sondages_t1_hyp', [])}
    ajout, ecartes = [], []
    for s in sondages(lire()):
        k = (s['fin'], s['institut'])
        if k not in pub or k in connus or not s['hyp']: continue
        moy = defaultdict(list)
        for h in s['hyp']:
            for c, v in h.items(): moy[c].append(v)
        P = pub[k]
        bon = set(moy) >= set(P) and all(abs(sum(moy[c]) / len(moy[c]) - P[c][0]) < 0.011 and len(moy[c]) == P[c][1] for c in P)
        if not bon:
            ecartes.append('%s %s : le détail de Wikipédia ne redonne pas les scores publiés' % k); continue
        if any(abs(sum(v for c, v in h.items() if c in P) - 100) > 1.01 for h in s['hyp']):
            ecartes.append('%s %s : une hypothèse ne fait pas 100 %% dans le tableau de Wikipédia' % k); continue
        vus = defaultdict(int)
        for h in s['hyp']:
            cs = [c for c in h if c in P]; cle = 'c:' + '+'.join(sorted(cs)); vus[cle] += 1
            if vus[cle] > 1: cle += '#%d' % vus[cle]  # deux hypothèses aux mêmes candidats : séparées, jamais rapprochées
            for c in cs:
                ajout.append({'date': k[0], 'institut': k[1], 'hyp': cle, 'libelle': 'avec ' + ', '.join(sorted(cs)),
                              'candidat': c, 'score': '%g' % h[c], 'source': 'Wikipédia, recoupé avec les scores publiés'})
        connus.add(k)
        print('%s %-11s %d hypothèses reprises de Wikipédia (moyennes identiques aux scores publiés)' % (k[0], k[1], len(s['hyp'])))
    for e in ecartes: print('écarté :', e)
    if ecrire and ajout:
        ds.setdefault('sondages_t1_hyp', []).extend(ajout)
        json.dump(D, open(os.path.join(ROOT, 'data.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
        print('Écrit : %d lignes dans datasets.sondages_t1_hyp.' % len(ajout))


if __name__ == '__main__':
    main()

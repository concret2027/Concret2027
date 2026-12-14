#!/usr/bin/env python3
"""Potentiel électoral et image des candidats, lus dans les notices de la Commission des sondages (bloc « Intentions,
potentiel, image » du Baromètre, donnees/potentiel.json).

Deux séries, chacune d'un seul institut, avec toujours la même question (on ne mélange jamais deux instituts sur une courbe) :
- potentiel : Toluna Harris Interactive pour L'Opinion, « Suivi du potentiel électoral » : « Si la prochaine élection
  présidentielle en France avait lieu dimanche prochain, pourriez-vous voter pour chacune des personnalités suivantes ? »,
  base inscrits, % de Oui (le chiffre de l'institut, tel quel) ;
- image : Elabe, « Observatoire politique » (mensuel) : « Pour chacune des personnalités suivantes, indiquez si vous en avez
  une image positive ou une image négative ? », % total image positive (colonne « publié »).
Chaque vague garde sa notice (numéro, lien) et les dates du terrain ; la date retenue est le dernier jour du terrain.
Une notice illisible est écartée et listée, jamais devinée.

  python3 outils/potentiel.py            affiche ce qui est lu, sans rien écrire
  python3 outils/potentiel.py --ecrire   écrit donnees/potentiel.json (garde les vagues déjà lues si la Commission est injoignable)"""
import json, os, re, subprocess, sys, tempfile, unicodedata
from datetime import date
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sondages as S

ROOT = S.ROOT
SORTIE = os.path.join(ROOT, 'donnees', 'potentiel.json')
CACHE = os.path.join(tempfile.gettempdir(), 'concret-notices-pleines')

SERIES = {
    'potentiel': {
        'institut': 'Toluna Harris Interactive', 'commanditaire': "CommStrat et L'Opinion",
        'titre': re.compile(r'harris|toluna', re.I), 'marque': 'Suivi du potentiel électoral de différentes',
        'question': "Si la prochaine élection présidentielle en France avait lieu dimanche prochain, pourriez-vous voter pour chacune des personnalités suivantes ?",
        'mesure': "% de Oui, parmi les inscrits sur les listes électorales",
    },
    'image': {
        'institut': 'Elabe', 'commanditaire': 'Les Echos',
        'titre': re.compile(r'observatoire', re.I), 'marque': 'image positive ou une image',
        'question': "Pour chacune des personnalités suivantes, indiquez si vous en avez une image positive ou une image négative ?",
        'mesure': "% d'image positive, parmi les Français de 18 ans et plus",
    },
}

# Les noms des notices, ramenés à ceux du Baromètre (nom de famille, comme dans datasets.sondages_t1).
COURT = {'Marine Le Pen': 'Le Pen', 'Jordan Bardella': 'Bardella', 'Jean-Luc Mélenchon': 'Mélenchon', 'David Lisnard': 'Lisnard',
         'Édouard Philippe': 'Philippe', 'Raphaël Glucksmann': 'Glucksmann', 'Bruno Retailleau': 'Retailleau', 'Gabriel Attal': 'Attal',
         'Éric Zemmour': 'Zemmour', 'Fabien Roussel': 'Roussel', 'Marine Tondelier': 'Tondelier', 'Nathalie Arthaud': 'Arthaud',
         'Nicolas Dupont-Aignan': 'Dupont-Aignan', 'Dominique de Villepin': 'Villepin', 'François Hollande': 'Hollande',
         'Christine Lagarde': 'Lagarde', 'Sarah Knafo': 'Knafo', 'Natacha Polony': 'Polony', 'Teddy Riner': 'Riner',
         'Sébastien Lecornu': 'Lecornu', 'François Ruffin': 'Ruffin', 'Gérald Darmanin': 'Darmanin', 'Ségolène Royal': 'Royal',
         'François Asselineau': 'Asselineau', 'Olivier Faure': 'Faure', 'Jérôme Guedj': 'Guedj', 'Bruno Le Maire': 'Le Maire'}
ACCENTS = {'Edouard': 'Édouard', 'Eric': 'Éric', 'Elisabeth': 'Élisabeth', 'De Villepin': 'de Villepin', 'De Villiers': 'de Villiers'}


def nom(n):
    n = re.sub(r'\s+', ' ', n).strip()
    for a, b in ACCENTS.items():
        n = re.sub(r'\b%s\b' % a, b, n)
    return n


def sans_accents(s):
    return ''.join(c for c in unicodedata.normalize('NFD', s) if unicodedata.category(c) != 'Mn').lower()


def texte_complet(n):
    """Toutes les pages de la notice (les résultats sont souvent loin dans le PDF), mises en cache."""
    os.makedirs(CACHE, exist_ok=True)
    num = n['add'].rsplit('/', 1)[1]
    f = os.path.join(CACHE, num + '.txt')
    if os.path.exists(f):
        t = open(f, encoding='utf-8').read()
        return t, open(f + '.url', encoding='utf-8').read()
    url = None
    for u in [n['add']] + [S.CDS + x % num for x in ('/notices/medias/fichiers/add/%s', '/medias/fichiers/add/%s',
                                                     '/medias/fichiers/open/%s', '/notices/open/%s')]:
        try:
            r = S.redirection(u)
        except Exception:
            r = None
        if r and '/notices/' in r and r.lower().endswith('.pdf'):
            url = r.replace('/notices/files/notices/', '/files/notices/'); break
    if not url:
        return '', ''
    pdf = os.path.join(CACHE, num + '.pdf')
    open(pdf, 'wb').write(S.get_bin(url))
    t = subprocess.run(['pdftotext', '-layout', pdf, '-'], capture_output=True, text=True).stdout
    os.remove(pdf)
    open(f, 'w', encoding='utf-8').write(t); open(f + '.url', 'w', encoding='utf-8').write(url)
    return t, url


def terrain(t):
    """Dates du terrain : « du 27 au 28 mai 2025 », « du 30 juin au 1er juillet 2026 ». Renvoie (texte, date de fin ISO)."""
    m = re.search(r"(?:du|entre le)\s+(\d{1,2})(?:er)?(?:\s+([a-zéû]+))?\s+(?:au|et)\s+(\d{1,2})(?:er)?\s+([a-zéû]+)\s+(20\d\d)", t, re.I)
    if not m or m.group(4).lower() not in S.MOIS:
        return None, None
    j1, m1, j2, m2, a = m.groups()
    fin = date(int(a), S.MOIS[m2.lower()], int(j2))
    txt = '%s%s au %s %s %s' % (j1, (' ' + m1) if m1 else '', '1er' if j2 == '1' else j2, m2.lower(), a)
    return txt, fin.isoformat()


def lire_potentiel(t):
    m = re.search(r"Le potentiel électoral de différentes personnalités publiques françaises\n(.*?)Note de lecture", t, re.S)
    if not m:
        return None
    out = {}
    for l in m.group(1).split('\n'):
        for g in re.finditer(r"([A-ZÉÈ][A-Za-zÀ-ÿ'’.\- ]*?[a-zà-ÿ])\s+(\d{1,2})(?:\s+[+-]\d+)?(?=\s{2,}|\s*$)", l):
            out[nom(g.group(1))] = int(g.group(2))
    # La note de lecture redonne le premier chiffre : contrôle de la lecture.
    lec = re.search(r"Note de lecture : (\d{1,2}) ?% des Français indiquent qu.ils pourraient voter pour ([^\n]+?) si", t)
    if lec and out.get(nom(lec.group(2))) != int(lec.group(1)):
        return None
    return out


def lire_image(t):
    """Le tableau « % total image positive » : chaque ligne « Prénom Nom   chiffre », après le titre du tableau."""
    m = None
    for m in re.finditer(r"TOTAL IMAGE", t):
        pass
    if not m:
        return None
    out = {}
    vide = 0
    for l in t[m.end():].split('\n')[1:]:
        g = re.match(r"\s*([A-ZÉÈ][A-Za-zÀ-ÿ'’.\- ]*?[a-zà-ÿ])\s{2,}(\d{1,3})\s*$", l)
        if g and not g.group(1).startswith('Effectifs'):
            out[nom(g.group(1))] = int(g.group(2)); vide = 0
        elif not l.strip():
            vide += 1
            if out and vide >= 3:
                break
        elif out and not re.match(r"\s*\d+\s*$", l):
            break
    return out if len(out) >= 10 else None


def main():
    ecrire = '--ecrire' in sys.argv
    ancien = {}
    if os.path.exists(SORTIE):
        ancien = json.load(open(SORTIE, encoding='utf-8'))
    try:
        L = S.liste()
    except IOError as e:
        print('Commission des sondages injoignable :', e)
        sys.exit(1)
    res = {k: [] for k in SERIES}
    ecartees = []
    for n in L:
        for k, s in SERIES.items():
            if not s['titre'].search(n['titre']):
                continue
            t, url = texte_complet(n)
            if s['marque'] not in re.sub(r'\s+', ' ', t):
                continue
            terr, fin = terrain(t)
            vals = (lire_potentiel if k == 'potentiel' else lire_image)(t)
            num = re.match(r'(\d+)', n['titre']).group(1)
            if not vals or not fin:
                ecartees.append('%s : notice %s sans le tableau attendu (%s)' % (k, num, n['titre'])); continue
            res[k].append({'date': fin, 'terrain': terr, 'notice': num, 'url': url,
                           'valeurs': {COURT.get(x, x): v for x, v in sorted(vals.items(), key=lambda x: -x[1])}})
    # Une vague par date (une notice déposée deux fois ne compte qu'une fois), la plus ancienne d'abord.
    for k in res:
        par = {}
        for v in res[k]:
            par.setdefault(v['date'], v)
        res[k] = [par[d] for d in sorted(par)]
        # Une vague déjà lue et absente de la liste du jour (la Commission n'affiche que ses dernières notices) est gardée.
        for v in ancien.get('series', {}).get(k, {}).get('vagues', []):
            if v['date'] not in par:
                res[k].append(v)
        res[k].sort(key=lambda v: v['date'])
    for k, vs in res.items():
        print('%s : %d vagues (%s)' % (k, len(vs), SERIES[k]['institut']))
        for v in vs:
            top = ', '.join('%s %d' % x for x in list(v['valeurs'].items())[:5])
            print('  %s  notice %s  %d personnalités  %s' % (v['date'], v['notice'], len(v['valeurs']), top))
    for e in ecartees:
        print('  écartée :', e)
    if ecrire:
        out = {'source': 'Notices de la Commission des sondages, lues par outils/potentiel.py',
               'mis_a_jour': date.today().isoformat(),
               'series': {k: {x: SERIES[k][x] for x in ('institut', 'commanditaire', 'question', 'mesure')} | {'vagues': res[k]}
                          for k in SERIES},
               'ecartees': ecartees}
        if ancien.get('passes'):
            out['passes'] = ancien['passes']
        json.dump(out, open(SORTIE, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
        print('Écrit :', os.path.relpath(SORTIE, ROOT))


if __name__ == '__main__':
    main()

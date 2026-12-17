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
    'potentiel_rtl': {
        'groupe': 'potentiel', 'institut': 'Toluna Harris Interactive', 'commanditaire': 'RTL',
        'titre': re.compile(r'harris', re.I), 'marque': 'Le potentiel électoral des principales personnalités politiques',
        'question': "Si la prochaine élection présidentielle en France avait lieu dimanche prochain, pourriez-vous voter pour chacune des personnalités suivantes ? (échelle de 0 à 10)",
        'mesure': "% de notes de 7 à 10, parmi les inscrits sur les listes électorales",
    },
    'image': {
        'institut': 'Elabe', 'commanditaire': 'Les Echos',
        'titre': re.compile(r'observatoire', re.I), 'marque': 'image positive ou une image',
        'question': "Pour chacune des personnalités suivantes, indiquez si vous en avez une image positive ou une image négative ?",
        'mesure': "% d'image positive, parmi les Français de 18 ans et plus",
    },
    'image_ifop': {
        'groupe': 'image', 'institut': 'Ifop-Fiducial', 'commanditaire': 'Paris Match et Sud Radio',
        'titre': re.compile(r'ifop', re.I), 'marque': 'Le tableau de bord des personnalités',
        'question': "Pour chacune des personnalités suivantes, en avez-vous une excellente opinion, une bonne opinion, une mauvaise opinion, une très mauvaise opinion ou vous ne la connaissez pas suffisamment ?",
        'mesure': "% d'excellente ou de bonne opinion, parmi les Français de 18 ans et plus",
    },
    'adhesion': {
        'groupe': 'adhesion', 'institut': 'Odoxa', 'commanditaire': 'Mascaret, Public Sénat et la presse régionale',
        'titre': None, 'marque': None,
        'question': "Pour chacune des personnalités politiques suivantes, dites-nous si vous la soutenez, si vous éprouvez de la sympathie pour elle, si vous ressentez de l’indifférence à son égard ou si vous la rejetez.",
        'mesure': "% de « vous la soutenez » ou « vous éprouvez de la sympathie pour elle » (cote d'adhésion), parmi les Français de 18 ans et plus",
    },
}
SERIES['potentiel']['groupe'] = 'potentiel'
SERIES['image']['groupe'] = 'image'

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
    """Dates du terrain : « du 27 au 28 mai 2025 », « du 30 juin au 1er juillet 2026 ». Renvoie (texte, date de fin ISO).
    La mise en page en colonnes peut couper la phrase : chaque colonne d'une ligne est aussi lue avec le début de la
    ligne suivante, à la même place."""
    rx = r"(?:du|entre le)\s+(\d{1,2})(?:er)?(?:\s+([a-zéû]+))?\s+(?:au|et)\s+(\d{1,2})(?:er)?\s+([a-zéû]+)\s+(20\d\d)"
    L = t.split('\n')
    essais = []
    for k, l in enumerate(L[:400]):
        for m in re.finditer(r'\S+(?: \S+)*', l):
            seg = m.group(0)
            if not re.search(r'(?:du|entre le)\s+\d', seg):
                continue
            suite = L[k + 1] if k + 1 < len(L) else ''
            nxt = re.match(r'\s*(\S+(?: \S+)*)', suite)
            essais += [seg, seg + ' ' + (nxt.group(1) if nxt else '')]
    for e in essais:
        m = re.search(rx, e, re.I)
        if m and m.group(4).lower() in S.MOIS:
            j1, m1, j2, m2, a = m.groups()
            fin = date(int(a), S.MOIS[m2.lower()], int(j2))
            txt = '%s%s au %s %s %s' % (j1, (' ' + m1) if m1 else '', '1er' if j2 == '1' else j2, m2.lower(), a)
            return txt, fin.isoformat()
    return None, None


def lire_potentiel(t):
    m = re.search(r"Le potentiel électoral de différentes personnalités publiques françaises\n(.*?)Note de lecture", t, re.S)
    if not m:
        return None
    out = {}
    L = m.group(1).split('\n')
    for k, l in enumerate(L):
        for g in re.finditer(r"([A-ZÉÈ][A-Za-zÀ-ÿ'’.\- ]*?[a-zà-ÿ])\s+(\d{1,2})(?:\s+[+-]\d+)?(?=\s{2,}|\s*$)", l):
            out[nom(g.group(1))] = int(g.group(2))
        # Un nom sans chiffre sur sa ligne : la mise en page a mis son chiffre sur la ligne suivante ou précédente,
        # juste à droite du nom (avant la colonne suivante). Seul un chiffre seul à cet endroit est pris.
        for g in re.finditer(r"([A-ZÉÈ][a-zà-ÿ'’-]+(?:[ -](?:de |De |Le )?[A-ZÉÈ][A-Za-zÀ-ÿ'’-]+)+)(?=\s{2,}[A-ZÉÈ]|\s*$)", l):
            n = nom(g.group(1))
            if n in out:
                continue
            fin = g.end(); suite = re.search(r'[A-ZÉÈ]', l[fin:]); borne = fin + (suite.start() if suite else 45)
            for v in (L[k + 1] if k + 1 < len(L) else '', L[k - 1] if k else ''):
                x = [h for h in re.finditer(r'(?<![\d+-])(\d{1,2})(?!\d)', v) if fin - 2 <= h.start() <= borne]
                if len(x) == 1 and not re.search(r'[A-Za-z]', v[fin:x[0].start()]):
                    out[n] = int(x[0].group(1)); break
    # La note de lecture redonne le premier chiffre : contrôle de la lecture.
    lec = re.search(r"Note de lecture : (\d{1,2}) ?% des Français indiquent qu.ils pourraient voter pour ([^\n]+?) si", t)
    if lec and out.get(nom(lec.group(2))) != int(lec.group(1)):
        return None
    return out


def lire_image_classement(t):
    """Rapports d'Elabe (site de l'institut) : « Le classement des personnalités », auprès de l'ensemble des Français ;
    chaque ligne : nom, parts « très positive », « plutôt positive », … puis TOTAL POSITIVE et l'évolution. Le total
    doit redonner la somme des deux premières parts (à 1 point près, arrondis), sinon la ligne n'est pas lue."""
    # Le premier tableau qui suit la question est celui de l'ensemble des Français (les suivants : électorats).
    q = 'Pour chacune des personnalités suivantes, indiquez si vous en avez une image positive ou une image négative'
    i = t.find('Le classement des personnalités')
    while i >= 0 and 'ensemble des Français' not in t[i:i + 300]:
        i = t.find('Le classement des personnalités', i + 10)
    if i < 0:
        i = t.find(q)
    if i < 0:
        return None
    k = t.find(q, i)
    j = t.find(q, k + len(q)) if k >= 0 else -1
    out = {}
    for l in t[i:j if j > 0 else i + 20000].split('\n'):
        l = re.sub(r'^\s*(?:Une image (?:très|plutôt) (?:positive|négative)|Sans opinion)\s{2,}', ' ', l)
        g = re.match(r"\s*([A-ZÉÈ][A-Za-zÀ-ÿ'’.\- ]*?[a-zà-ÿ])\s{1,}(\d.*)$", l)
        if not g:
            continue
        reste = re.sub(r'\s+(?:[+-]\d+|=|NP\*?)\s*$', '', g.group(2))
        nb = [int(x) for x in re.findall(r'\d+', reste)]
        if len(nb) >= 4 and abs(nb[0] + nb[1] - nb[-1]) <= 1:
            out[nom(g.group(1))] = nb[-1]
    return out if len(out) >= 10 else None


def lire_image(t):
    """Le tableau « % total image positive » : chaque ligne « Prénom Nom   chiffre », après le titre du tableau."""
    m = None
    for m in re.finditer(r"TOTAL IMAGE", t):
        pass
    if not m:
        return lire_image_classement(t)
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
    return out if len(out) >= 10 else lire_image_classement(t)


def lire_potentiel_rtl(t):
    """Tableau « Le potentiel électoral des principales personnalités politiques » : notes 0-3, 4-6, 7-8, 9-10 (en %),
    puis la note moyenne. Le potentiel est la part des notes de 7 à 10 (7-8 + 9-10). Une ligne dont les quatre parts
    ne font pas 100 (à 2 points près, arrondis) n'est pas lue : la personnalité n'a pas de chiffre pour cette vague."""
    i = t.find('Le potentiel électoral des principales personnalités politiques')
    j = t.find('Notes de 0 à 3', i)
    if i < 0 or j < 0:
        return None
    out = {}
    for l in t[i:j].split('\n'):
        g = re.match(r"\s*([A-ZÉÈ][A-Za-zÀ-ÿ'’.\- ]*?[a-zà-ÿ])\s{2,}(.*)$", l)
        if not g:
            continue
        nb = re.findall(r'(?<![\d,+-])(\d{1,3})(?![\d,])', g.group(2))
        moy = re.search(r'\d,\d', g.group(2))
        if not moy:
            continue
        nb = re.findall(r'(?<![\d,+-])(\d{1,3})(?![\d,])', g.group(2)[:moy.start()])
        if len(nb) != 4 or abs(sum(map(int, nb)) - 100) > 2:
            continue  # deux chiffres collés par la mise en page (« 3 2 » lu « 32 ») : cette ligne n'est pas lue
        out[nom(g.group(1))] = int(nb[2]) + int(nb[3])
    return out if len(out) >= 8 else None


def lire_image_ifop(t):
    """Excellente + bonne opinion, colonne « poids » (redressée). Deux mises en page :
    - un classement « Personnalité  Brut  % Brut  Poids  % Poids » (la part « % Poids » est déjà le total) ;
    - des fiches par personnalité, une ou deux par ligne, chaque réponse avec ses chiffres bruts puis redressés
      (le libellé « Une EXCELLENTE opinion » est parfois coupé sur deux lignes, les chiffres entre les deux).
    Une fiche dont les chiffres ne se rangent pas sous les noms rend toute la vague illisible."""
    if 'excellente' not in t or 'bonne opinion' not in t:
        return None
    out = {}
    for g in re.finditer(r"(?m)^\s*([A-ZÉÈ][A-Za-zÀ-ÿ'’.\- ]*?[a-zà-ÿ])\s+\d+\s+\d{1,3},\d %\s+\d+\s+(\d{1,3},\d) %\s*$", t):
        out[nom(g.group(1))] = float(g.group(2).replace(',', '.'))
    if len(out) >= 10:
        return out
    # Rapports publiés sur le site d'Ifop (2025-2026) : « Récapitulatif TOTAL « Bonne opinion » », une ligne par
    # personnalité : rang, (rang du mois précédent), nom, total (évolution).
    out = {}
    if 'Récapitulatif TOTAL' in t:
        for g in re.finditer(r"(?m)^\s*\d+\s+\((?:\d+|-|NP|nouveau|Nouveau)?\)\s+([A-ZÉÈ][A-Za-zÀ-ÿ'’.\- ]*?[a-zà-ÿ])\s{2,}(\d{1,2})% \(", t):
            out.setdefault(nom(g.group(1)), float(g.group(2)))
        if len(out) >= 10:
            return out
    out, noms, acc, attente = {}, [], {}, None
    for l in t.split('\n'):
        segs = [re.sub(r'\s*\(Répondants.*?\)', '', x) for x in re.split(r'\s{3,}', l.strip())]
        if 1 <= len(segs) <= 2 and all(re.match(r"^[A-ZÉÈ][a-zà-ÿ'’-]+(?:[ -](?:de |d’|Le )?[A-ZÉÈ][A-Za-zÀ-ÿ'’-]+)+$", x)
                                       and not re.search(r'[A-ZÉÈ]{3,}', x) for x in segs):
            noms = [nom(x) for x in segs]; acc = {n: [] for n in noms}; attente = None; continue
        if not noms:
            continue
        v = [float(x.replace(',', '.')) for x in re.findall(r'\d{1,3},\d', l)]
        if re.search(r'EXCELLENTE|BONNE opinion', l):
            attente = None
            if not v:
                attente = True; continue
        elif not (attente and v):
            if re.search(r'MAUVAISE', l):
                attente = None
            continue
        attente = None
        if len(v) != 2 * len(noms):
            return None
        for k, n in enumerate(noms):
            acc[n].append(v[2 * k + 1])
        if all(len(acc[n]) == 2 for n in noms):
            for n in noms:
                out[n] = round(sum(acc[n]), 1)
            noms = []
    return out if len(out) >= 10 else None


# Vagues du « Suivi du potentiel électoral » (Toluna Harris Interactive pour CommStrat et L'Opinion) que la Commission
# des sondages n'a pas en ligne : lues dans le rapport de l'institut, publié sur son site (pages « L'Opinion des Français
# à l'égard de la Présidentielle »). Seulement pour une date que les notices n'ont pas.
TOLUNA = 'https://tolunacorporate.com/fr/lopinion-des-francais-a-legard-de-la-presidentielle%s/'
TOLUNA_PAGES = [''] + ['-%d' % i for i in range(2, 13)] + ['-vague-%d' % i for i in range(1, 13)]
# Rapport qu'aucune de ces pages ne lie (trouvé par recherche sur le site de l'institut).
TOLUNA_PDF = ['https://tolunacorporate.com/wp-content/uploads/2026/07/Rapport-Toluna-Suivi-du-potentiel-de-vote-a-la-presidentielle-Commstrat-V7-Juin-2026-3.pdf']


def rapports_toluna():
    vus, out = set(), []
    for suf in TOLUNA_PAGES:
        try:
            page = S.get_bin(TOLUNA % suf).decode('utf-8', 'replace')
        except Exception:
            continue
        for url in (TOLUNA_PDF if suf == '' else []) + re.findall(r'https://tolunacorporate\.com/wp-content/uploads/[^"\']*Suivi-du-potentiel[^"\']*\.pdf', page):
            if url in vus:
                continue
            vus.add(url)
            f = os.path.join(CACHE, 'toluna-' + re.sub(r'\W', '_', url.rstrip('/').rsplit('/', 1)[1]) + '.txt')
            if not os.path.exists(f):
                os.makedirs(CACHE, exist_ok=True)
                pdf = f[:-4] + '.pdf'
                open(pdf, 'wb').write(S.get_bin(url))
                open(f, 'w', encoding='utf-8').write(subprocess.run(['pdftotext', '-layout', pdf, '-'], capture_output=True, text=True).stdout)
                os.remove(pdf)
            t = open(f, encoding='utf-8').read()
            terr, fin = terrain(t)
            vals = lire_potentiel(t)
            vague = re.search(r'-(V\d+)-', url)
            if vals and fin:
                out.append({'date': fin, 'terrain': terr, 'notice': None, 'rapport': vague.group(1) if vague else 'rapport', 'url': url,
                            'valeurs': {COURT.get(x, x): v for x, v in sorted(vals.items(), key=lambda x: -x[1])}})
    return out


# Mois du « Tableau de bord des personnalités » d'Ifop (Paris Match et Sud Radio) que la Commission des sondages n'a
# pas : rapport publié par Ifop sur son site (page de l'article du mois, sinon le fichier du mois à son adresse habituelle).
IFOP = 'https://www.ifopgroup.com'
MOIS_FR = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre']


def _pdf_texte(url, prefixe):
    f = os.path.join(CACHE, prefixe + re.sub(r'\W', '_', url.rstrip('/').rsplit('/', 1)[1]) + '.txt')
    if not os.path.exists(f):
        b = S.get_bin(url)
        if not b.startswith(b'%PDF'):
            return ''
        os.makedirs(CACHE, exist_ok=True)
        pdf = f[:-4] + '.pdf'
        open(pdf, 'wb').write(b)
        open(f, 'w', encoding='utf-8').write(subprocess.run(['pdftotext', '-layout', pdf, '-'], capture_output=True, text=True).stdout)
        os.remove(pdf)
    return open(f, encoding='utf-8').read()


def rapports_ifop(debut=(2025, 4)):
    out = []
    a, m = debut
    while (a, m) <= (date.today().year, date.today().month):
        nomm = '%s-%d' % (MOIS_FR[m - 1], a)
        urls = []
        try:
            page = S.get_bin('%s/article/tableau-de-bord-des-personnalites-%s' % (IFOP, nomm)).decode('utf-8', 'replace')
            urls = sorted(set(re.findall(r'https://www\.ifop(?:group)?\.com/wp-content/uploads/[^"\']*personnalit[^"\']*\.pdf', page)))
        except Exception:
            pass
        base = '%s/wp-content/uploads/%d/%02d/tableau-de-bord-des-personnalites-%s' % (IFOP, a, m, nomm)
        urls += [base + '.pdf', base + '-.pdf']
        for url in urls:
            try:
                t = _pdf_texte(url, 'ifop-')
            except Exception:
                t = ''
            if not t:
                continue
            terr, fin = terrain(t) if t else (None, None)
            vals = lire_image_ifop(t) if t else None
            if vals and fin:
                out.append({'date': fin, 'terrain': terr, 'notice': None, 'rapport': nomm.replace('-', ' '), 'url': url,
                            'valeurs': {COURT.get(x, x): v for x, v in sorted(vals.items(), key=lambda x: -x[1])}})
            break
        m += 1
        if m > 12:
            a, m = a + 1, 1
    return out

ELABE_PAGES = ['barometre-politique-avril-2025', 'barometre-politique-mai-2025', 'barometre-politique-juin-2025',
               'barometre-politique-juillet-2025', 'barometre-politique-aout2025', 'barometre-politique-septembre2025',
               'barometre-politique-oct-2025', 'barometre-politique-nov-2025', 'lobservatoire-politique-decembre-2025',
               'lobservatoire-politique-janvier-2026', 'lobservatoire-politique-fevrier-2026',
               'lobservatoire-politique-mars-2026', 'lobservatoire-politique-avril-2026',
               'lobservatoire-politique-mai-2026', 'lobservatoire-politique-juin-2026']


def _mois_elabe(nom):
    m = re.search(r'(avril|mai|juin|juillet|aout|septembre|oct|nov|decembre|janvier|fevrier|mars)-?(\d{4})$', nom)
    mois = {'aout': 'août', 'oct': 'octobre', 'nov': 'novembre', 'decembre': 'décembre', 'fevrier': 'février'}
    return '%s %s' % (mois.get(m.group(1), m.group(1)), m.group(2))


def rapports_elabe():
    """Vagues de l'Observatoire politique Elabe (Les Echos) lues dans le rapport publié sur elabe.fr."""
    out = []
    for nom in ELABE_PAGES:
        try:
            page = S.get_bin('https://elabe.fr/%s/' % nom).decode('utf-8', 'replace')
        except Exception:
            continue
        urls = sorted(set(re.findall(r'https://elabe\.fr/fichier-pdf/[^"\'\s<>]+', page)))
        for url in urls:
            try:
                t = _pdf_texte(url, 'elabe-')
            except Exception:
                t = ''
            if not t:
                continue
            terr, fin = terrain(t)
            vals = lire_image(t)
            if vals and len(vals) >= 10 and fin:
                out.append({'date': fin, 'terrain': terr, 'notice': None, 'rapport': _mois_elabe(nom),
                            'url': url, 'valeurs': {COURT.get(x, x): v for x, v in sorted(vals.items(), key=lambda x: -x[1])}})
                break
    return out


ODOXA = 'https://www.odoxa.fr/sondages/barometre-politique/'


def terrain_odoxa(t):
    """« interrogés par internet les 9 et 10 décembre 2026 » (ou « du 9 au 10 … ») : (texte, date de fin ISO)."""
    m = re.search(r"interrog\w*\s+par\s+internet\s+(?:les?|du)\s+(\d{1,2})(?:er)?(?:\s+([a-zéû]+))?\s+(?:et|au)\s+(\d{1,2})(?:er)?\s+([a-zéû]+)\s+(20\d\d)", re.sub(r'\s+', ' ', t), re.I)
    if not m or m.group(4).lower() not in S.MOIS:
        return terrain(t)
    j1, m1, j2, m2, a = m.groups()
    fin = date(int(a), S.MOIS[m2.lower()], int(j2))
    return '%s%s au %s %s %s' % (j1, (' ' + m1) if m1 else '', '1er' if j2 == '1' else j2, m2.lower(), a), fin.isoformat()


def lire_odoxa(t):
    """« Palmarès de l'adhésion » (ensemble des Français) : nom, « vous la soutenez », « sympathie », total (en %), sur une ou
    deux colonnes. Le total doit redonner la somme des deux parts (à 1 point près, arrondis), sinon il n'est pas lu. Un nom
    seul sur sa ligne (mise en page) est rattaché aux chiffres de la ligne suivante, à la même place.
    « Palmarès du rejet » : nom, part. Renvoie (adhésion, rejet)."""
    nomrx = r"([A-ZÉÈ][A-Za-zÀ-ÿ'’.\-]*(?: (?:de |d’|Le |La )?[A-ZÉÈ][A-Za-zÀ-ÿ'’.\-]*)+)"
    pc = r"(\d{1,2})\s?%"

    def sections(debut, fin, exclure=None):
        """Toutes les pages du tableau (« (1/2) », « (2/2) »), sauf celles marquées « exclure »."""
        out, i = [], 0
        while True:
            i = t.find(debut, i)
            if i < 0:
                return out
            if not exclure or exclure not in t[i:i + 200]:
                j = t.find(fin, i)
                out.append(t[i:j if j > 0 else i + 8000].split('\n'))
            i += 10

    adh, rej = {}, {}
    for L in sections('Palmarès de l’adhésion', 'Vous la soutenez', 'selon la proximit'):
        for k, l in enumerate(L):
            l = l.replace('*', ' ')
            for g in re.finditer(r"(?:" + nomrx + r"\s+)?" + pc + r"\s*" + pc + r"\s+" + pc, l):
                a1, a2, tot = int(g.group(2)), int(g.group(3)), int(g.group(4))
                if abs(a1 + a2 - tot) > 1:
                    continue
                n = g.group(1)
                if not n and k:
                    seul = [m for m in re.finditer(nomrx, L[k - 1]) if abs(m.start() - g.start()) < 60 and not re.search(r'\d', L[k - 1][m.end():m.end() + 30])]
                    n = seul[-1].group(1) if seul else None
                if n:
                    adh.setdefault(nom(n), tot)
            # Nom et total sur une ligne, les deux parts sur la suivante (« Marine Le Pen   36%  +1 » puis « -   21%   15% »).
            p = re.match(r"\s*(?:-|\d+(?:er|ème)?)?\s*" + pc + r"\s+" + pc + r"\s*$", l)
            if p and k:
                q = re.search(nomrx + r"\s+" + pc + r"\s+(?:[+-]\d+|=|Non testée?)(?:\s|$)", L[k - 1].replace('*', ' '))
                if q and abs(int(p.group(1)) + int(p.group(2)) - int(q.group(2))) <= 1:
                    adh.setdefault(nom(q.group(1)), int(q.group(2)))
    for L in sections('Palmarès du rejet', 'Vous la rejetez', 'selon la proximit'):
        for l in L:
            for g in re.finditer(nomrx + r"\s+" + pc + r"(?!\s+\d{1,2}\s?%)", l.replace('*', ' ')):
                rej.setdefault(nom(g.group(1)), int(g.group(2)))
    return (adh if len(adh) >= 10 else None), (rej if len(rej) >= 10 else None)


def rapports_odoxa(debut='2025-04-01'):
    """Baromètre politique d'Odoxa : la notice de la Commission ne donne que les questions ; les résultats sont lus dans
    le rapport publié sur odoxa.fr (page de chaque vague, lien vers le PDF)."""
    page = S.get_bin(ODOXA).decode('utf-8', 'replace')
    ev = sorted([(m.start(), 'L', m.group(1)) for m in re.finditer(r'href="(https://www\.odoxa\.fr/sondage/[^"#]+)"', page)] +
                [(m.start(), 'D', m.group(0)) for m in re.finditer(r'\d{2}/\d{2}/20\d\d', page)])
    vagues, der = [], None
    for _, k, v in ev:
        if k == 'L':
            der = v
        elif der and (v, der) not in vagues:
            vagues.append((v, der))
    out = []
    for d, lien in vagues:
        pub = '%s-%s-%s' % (d[6:], d[3:5], d[:2])
        if pub < debut:
            continue
        try:
            h = S.get_bin(lien).decode('utf-8', 'replace')
        except Exception:
            continue
        pdfs = [u for u in re.findall(r'https://www\.odoxa\.fr/wp-content/uploads/[^"\'\s<>&]+\.pdf', h) if 'barom' in u.lower()]
        for url in dict.fromkeys(pdfs):
            try:
                t = _pdf_texte(url, 'odoxa-')
            except Exception:
                t = ''
            if not t:
                continue
            terr, fin = terrain_odoxa(t)
            adh, rej = lire_odoxa(t)
            if adh and fin:
                v = {'date': fin, 'terrain': terr, 'notice': None, 'rapport': MOIS_FR[int(pub[5:7]) - 1].replace('fevrier', 'février').replace('aout', 'août').replace('decembre', 'décembre') + ' ' + pub[:4],
                     'url': url, 'page': lien, 'valeurs': {COURT.get(x, x): n for x, n in sorted(adh.items(), key=lambda x: -x[1])}}
                if rej:
                    v['rejet'] = {COURT.get(x, x): n for x, n in sorted(rej.items(), key=lambda x: -x[1])}
                out.append(v)
                break
    return out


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
            if not s['titre'] or not s['titre'].search(n['titre']):
                continue
            t, url = texte_complet(n)
            if s['marque'] not in re.sub(r'\s+', ' ', t):
                continue
            terr, fin = terrain(t)
            vals = {'potentiel': lire_potentiel, 'potentiel_rtl': lire_potentiel_rtl, 'image': lire_image, 'image_ifop': lire_image_ifop}[k](t)
            num = re.match(r'(\d+)', n['titre']).group(1)
            if not vals or not fin:
                ecartees.append({'serie': k, 'notice': num, 'url': url,
                                 'raison': 'dates du terrain illisibles dans la notice' if vals else 'tableau illisible dans la notice'}); continue
            res[k].append({'date': fin, 'terrain': terr, 'notice': num, 'url': url,
                           'valeurs': {COURT.get(x, x): v for x, v in sorted(vals.items(), key=lambda x: -x[1])}})
    # Les vagues de L'Opinion absentes de la Commission : rapport de l'institut (à une date que les notices n'ont pas).
    try:
        dates = {v['date'] for v in res['potentiel']}
        res['potentiel'] += [v for v in rapports_toluna() if v['date'] not in dates]
    except Exception as e:
        print('Rapports de Toluna Harris Interactive illisibles :', e)
    # Les mois d'Ifop absents de la Commission : rapport publié par Ifop (à moins de 15 jours d'une notice, c'est le même mois).
    try:
        dn = [date.fromisoformat(v['date']) for v in res['image_ifop']]
        res['image_ifop'] += [v for v in rapports_ifop() if all(abs((date.fromisoformat(v['date']) - x).days) > 15 for x in dn)]
    except Exception as e:
        print("Rapports d'Ifop illisibles :", e)
    # Les mois d'Elabe absents de la Commission : rapport publié par Elabe.
    try:
        dn = [date.fromisoformat(v['date']) for v in res['image']]
        res['image'] += [v for v in rapports_elabe() if all(abs((date.fromisoformat(v['date']) - x).days) > 15 for x in dn)]
    except Exception as e:
        print("Rapports d'Elabe illisibles :", e)
    # Odoxa : résultats lus dans les rapports publiés par l'institut (la notice ne les donne pas).
    try:
        res['adhesion'] += rapports_odoxa()
    except Exception as e:
        print("Rapports d'Odoxa illisibles :", e)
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
            top = ', '.join('%s %s' % x for x in list(v['valeurs'].items())[:5])
            print('  %s  %s  %d personnalités  %s' % (v['date'], 'notice ' + v['notice'] if v.get('notice') else 'rapport ' + v.get('rapport', ''), len(v['valeurs']), top.replace('.0 ', ' ')))
    vu = set()
    ecartees = [e for e in ecartees if not (e['notice'] in vu or vu.add(e['notice']))]
    for e in ecartees:
        print('  écartée : %(serie)s, notice %(notice)s, %(raison)s' % e)
    if ecrire:
        out = {'source': 'Notices de la Commission des sondages, lues par outils/potentiel.py',
               'mis_a_jour': date.today().isoformat(),
               'series': {k: {x: SERIES[k][x] for x in ('groupe', 'institut', 'commanditaire', 'question', 'mesure')} | {'vagues': res[k]}
                          for k in SERIES},
               'ecartees': ecartees}
        if ancien.get('passes'):
            out['passes'] = ancien['passes']
        json.dump(out, open(SORTIE, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
        print('Écrit :', os.path.relpath(SORTIE, ROOT))


if __name__ == '__main__':
    main()

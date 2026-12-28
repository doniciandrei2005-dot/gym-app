"""Builds public/micros.json: vitamins, minerals and fatty acids for the app's vitamin and mineral view (works offline).

Sources, all USDA FoodData Central, public domain (CC0 1.0), JSON downloads from https://fdc.nal.usda.gov/download-datasets :
- Foundation Foods + SR Legacy: for the foods in public/usda-foods.json, by fdcId.
- FNDDS (Survey foods): complete values for foods as eaten (dishes, sandwiches, drinks). Used as the "similar food"
  a packaged or restaurant food borrows from when its label lists no vitamins or minerals.

Usage: python3 -I scripts/build_micros.py public/usda-foods.json <survey.json> <sr_legacy.json> <foundation.json> [<older foundation.json>...] public/micros.json

US food is fortified where European food is not (folic acid, iron and B vitamins in flour, vitamins A and D in milk), so what
was added is taken out: folate counts only the food's own, B12 and E lose the listed added part, the flour vitamins and iron
lose what enrichment adds per microgram of folic acid (enriched minus unenriched all-purpose flour, SR Legacy), and milk and
yogurt get the vitamins A and D their own fat carries. Breakfast cereals are held to what plain grain has. A product that is fortified here says so on its label, and the app
uses the label.

Values per 100 g in the order of KEYS (same order as MICRO_KEYS in src/rules/micros.ts), 3 significant figures, null = not measured.
"""
import json, re, sys

# key: (nutrient numbers in order of preference, factor to the app's unit)
KEYS = {
    'a': (('320',), 1), 'c': (('401',), 1), 'd': (('328',), 1), 'e': (('323',), 1), 'k': (('430',), 1),
    'b1': (('404',), 1), 'b2': (('405',), 1), 'b3': (('406',), 1), 'b6': (('415',), 1), 'b9': (('432', '417'), 1), 'b12': (('418',), 1), 'chol': (('421',), 1),
    'ca': (('301',), 1), 'p': (('305',), 1), 'mg': (('304',), 1), 'fe': (('303',), 1), 'zn': (('309',), 1), 'cu': (('312',), 1), 'se': (('317',), 1), 'kal': (('306',), 1),
    'ret': (('319',), 1), 'sat': (('606',), 1), 'mufa': (('645',), 1), 'pufa': (('646',), 1), 'la': (('618', '675'), 1), 'ala': (('851', '619'), 1),
}

def sig(x):
    if x is None:
        return None
    y = float(f'{x:.3g}')
    return int(y) if y == int(y) else y

def values(food):
    by = {}
    for n in food.get('foodNutrients', []):
        num = n.get('nutrient', {}).get('number')
        if num and n.get('amount') is not None and num not in by:
            by[num] = float(n['amount'])
    if str(food.get('foodCode', '')).startswith('57') or re.match(r'Cereals ready-to-eat', food['description']):
        by.update({n: min(by[n], top) for n, top in CEREAL_MAX.items() if by.get(n) is not None})
    if str(food.get('foodCode', '')) in ('95311000', '95313200'):
        by.update(ENERGY_EU)
    natural(by, is_milk(food), str(food.get('foodCode', '')).startswith(('95', '92')))
    out = [sig(next((by[n] * f for n in nums if n in by), None)) for nums, f in KEYS.values()]
    # Long-chain omega-3: EPA + DHA in mg.
    long = [by[n] for n in ('629', '621') if n in by]
    out.append(sig(sum(long) * 1000) if long else None)
    return out, by

# Added to flour per microgram of folic acid: (enriched - unenriched) / 154.
FLOUR = {'404': 0.0043, '405': 0.0029, '406': 0.030, '303': 0.0225}

# European energy drinks list these per 100 ml; the American ones here have two to three times the B6.
ENERGY_EU = {'406': 8.5, '415': 0.8, '418': 2.5}

def natural(by, milk, drink):
    """Takes out what was added to the food."""
    folic = by.get('431') or 0
    if folic and not drink:
        for n, per in FLOUR.items():
            if by.get(n) is not None:
                by[n] = max(by[n] * 0.15, by[n] - per * folic)
    for total, added in (('418', '578'), ('323', '573')):
        if not drink and by.get(total) is not None and by.get(added):
            by[total] = max(0, by[total] - by[added])
    if milk and by.get('204') is not None:
        by['328'] = 0.03 * by['204']
        by['320'] = by['319'] = 14 * by['204']
    return by

# Breakfast cereals: most of what they list is added. What plain grain has at most, per 100 g.
CEREAL_MAX = {'320': 0, '319': 0, '401': 0, '328': 0, '418': 0, '404': 0.4, '405': 0.2, '406': 5, '415': 0.3, '301': 60, '303': 4, '309': 3}

def is_milk(food):
    name, code = food['description'], str(food.get('foodCode', ''))
    if code:
        return code.startswith(('111', '112', '114', '1151', '1154'))
    return bool(re.search(r'added vitamin|vitamin D fortified', name, re.I)) and not re.search(r'without added|cereal|juice|soy|almond', name, re.I)

BABY = re.compile(r'baby|infant|formula|human milk|toddler', re.I)
# A brand in brackets, e.g. "Cheeseburger (Burger King)": left out, the app shows no brand names.
BRAND = re.compile(r"\((?!NS|NFS|2%|1%|skim)[A-Z][^)]*\)|McDonald|Nesquik|Slim Fast|Herbalife|South Beach|Puerto Rican", re.I)
BRACKETS_OK = re.compile(r'\((?:[a-z0-9][^)]*)\)')

def main(args):
    list_path, survey, *rest, out = args
    ids = {row[0] for row in json.load(open(list_path))['foods']}
    usda = {}
    for path in rest:
        data = json.load(open(path))
        for f in data[next(iter(data))]:
            if f['fdcId'] in ids and f['fdcId'] not in usda:
                usda[f['fdcId']] = values(f)[0]
    like = []
    data = json.load(open(survey))
    for f in data[next(iter(data))]:
        name, cat = f['description'].strip(), (f.get('wweiaFoodCategory') or {}).get('wweiaFoodCategoryDescription', '')
        if BABY.search(cat) or BABY.search(name) or (BRAND.search(name) and not BRACKETS_OK.search(name)) or re.search(r'as ingredient|for use (with|on)|frozen meal|dinner,|school', name):
            continue
        v, by = values(f)
        if by.get('208') is None:
            continue
        like.append([int(f['foodCode']), name.replace(', NFS', ''), round(by['208']), v])
    json.dump({'source': 'USDA FoodData Central (Foundation Foods, SR Legacy, FNDDS 2021-2023), public domain', 'keys': [*KEYS, 'lc'],
               'usda': usda, 'like': like}, open(out, 'w'), separators=(',', ':'))
    print(len(usda), 'of', len(ids), 'USDA foods;', len(like), 'similar foods ->', out)

if __name__ == '__main__':
    main(sys.argv[1:])

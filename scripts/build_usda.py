"""Builds public/usda-foods.json, the raw-food list shipped inside the app (works offline, no API key).

Source: USDA FoodData Central, Foundation Foods + SR Legacy, JSON downloads from
https://fdc.nal.usda.gov/download-datasets . Public domain (CC0 1.0); credit "USDA FoodData Central".

Usage: python3 -I scripts/build_usda.py <foundation.json> <sr_legacy.json> public/usda-foods.json

Per food (per 100 g): [fdcId, name, kcal, protein, netCarbs, fat, fibre, sugar, salt, satFat, alcohol, servings]
netCarbs = carbohydrate by difference - fibre (USDA carbs are total; EU labels are net).
salt = sodium mg * 2.5 / 1000. servings = [[name, grams], ...] (at most 3). Missing values are null.
Foundation Foods win over SR Legacy for the same name. Fast-food, restaurant and baby foods are left out.
"""
import json, re, sys

def num(food, *numbers):
    for want in numbers:
        for n in food.get('foodNutrients', []):
            nu = n.get('nutrient', {})
            if nu.get('number') == want and n.get('amount') is not None:
                if want in ('208', '957', '958') and (nu.get('unitName') or '').lower() != 'kcal':
                    continue
                return float(n['amount'])
    return None

def r(x, nd=1):
    return None if x is None else round(x, nd)

def servings(food):
    out = []
    for p in food.get('foodPortions', []):
        g = p.get('gramWeight')
        if not g:
            continue
        unit = (p.get('measureUnit') or {}).get('name') or ''
        desc = p.get('portionDescription') or ''
        mod = p.get('modifier') or ''
        amt = p.get('amount') or p.get('value') or 1
        if unit in ('RACC', 'undetermined'):
            unit = ''
        name = desc if desc and desc != 'Quantity not specified' else ' '.join(x for x in [f'{amt:g}', unit, mod] if x).strip()
        if not name or name[0].isalpha() is False and len(name) < 2:
            continue
        name = name[:40]
        if any(n == name for n, _ in out):
            continue
        out.append([name, round(g, 1)])
        if len(out) == 3:
            break
    return out

def convert(food):
    kcal = num(food, '208', '958', '957')
    if kcal is None:
        return None
    carbs = num(food, '205')
    fibre = num(food, '291')
    sodium = num(food, '307')
    net = None if carbs is None else max(0.0, carbs - (fibre or 0))
    return [food['fdcId'], food['description'].strip(), r(kcal, 0), r(num(food, '203')), r(net), r(num(food, '204')),
            r(fibre), r(num(food, '269', '269.3')), None if sodium is None else round(sodium * 2.5 / 1000, 2),
            r(num(food, '606')), r(num(food, '221')), servings(food)]

# Restaurant and fast-food items carry chain brand names and are of little use here.
SKIP_CATEGORIES = {'Fast Foods', 'Restaurant Foods', 'Baby Foods'}

# Branded products: USDA writes the brand as an all-capitals part of the name ("..., RED BULL").
# They are left out so no brand names show in the app; packaged foods come from a barcode scan.
NOT_BRANDS = {'B2', 'B3', 'B6', 'B12', 'D2', 'BBQ', 'CONCORD'}

def branded(name):
    return any(re.fullmatch(r"[A-Z][A-Z0-9'&.\- ]{1,}", seg.strip()) and seg.strip() not in NOT_BRANDS
               for seg in name.split(','))

def main(found, legacy, out):
    rows, names = [], set()
    for path, key in ((found, 'FoundationFoods'), (legacy, 'SRLegacyFoods')):
        for f in json.load(open(path))[key]:
            cat = (f.get('foodCategory') or {}).get('description', '')
            if cat in SKIP_CATEGORIES:
                continue
            row = convert(f)
            if not row or row[1].lower() in names or branded(row[1]):
                continue
            names.add(row[1].lower())
            rows.append(row)
    rows.sort(key=lambda x: x[1].lower())
    json.dump({'source': 'USDA FoodData Central (Foundation Foods, SR Legacy), public domain', 'fields':
               ['fdcId', 'name', 'kcal', 'protein', 'net_carbs', 'fat', 'fibre', 'sugar', 'salt', 'sat_fat', 'alcohol_g', 'servings'],
               'foods': rows}, open(out, 'w'), separators=(',', ':'))
    print(len(rows), 'foods ->', out)

if __name__ == '__main__':
    main(*sys.argv[1:4])

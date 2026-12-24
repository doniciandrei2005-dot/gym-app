// The recipe library: healthy recipes written for this app, with nutrition worked out from USDA foods (public domain).
// Loaded only when the library is opened. recipes.test.ts holds every recipe to the healthy limits.
import type { Starter } from './starters';
import type { MealType } from '../rules/nutrition';

export interface LibraryRecipe extends Starter { meal: MealType; portions: number; minutes: number | null }

/** key: [USDA fdc id, kitchen name]. */
export const INGREDIENTS: Record<string, [number, string]> = {
  chx: [171077, 'Chicken breast, raw'],
  thigh: [173627, 'Chicken thigh, skinless, raw'],
  tbreast: [171098, 'Turkey breast, raw'],
  turkey: [172850, 'Turkey mince 7% fat, raw'],
  beef: [171790, 'Beef mince 5% fat, raw'],
  sirloin: [171804, 'Beef sirloin, lean, raw'],
  stew: [170810, 'Beef stewing cubes, raw'],
  veal: [175269, 'Veal leg, lean, raw'],
  porkt: [168249, 'Pork tenderloin, raw'],
  porkm: [169190, 'Pork mince 4% fat, raw'],
  lamb: [172486, 'Lamb leg, lean, raw'],
  rabbit: [172521, 'Rabbit, raw'],
  liver: [171060, 'Chicken liver, raw'],
  salmon: [175167, 'Salmon fillet, raw'],
  csalmon: [175175, 'Pink salmon, canned, drained'],
  tuna: [173709, 'Tuna in water, drained'],
  mackerel: [175119, 'Mackerel fillet, raw'],
  sardine: [175139, 'Sardines, canned, drained'],
  cod: [171955, 'Cod fillet, raw'],
  trout: [173717, 'Trout fillet, raw'],
  shrimp: [175179, 'Shrimp, raw'],
  tilapia: [175176, 'Tilapia fillet, raw'],
  herring: [175116, 'Herring fillet, raw'],
  mussel: [174216, 'Mussels, meat only, raw'],
  egg: [171287, 'Eggs, raw, without shell'],
  white: [172183, 'Egg whites, raw'],
  gyog: [170903, 'Greek yogurt 2%'],
  yog: [170886, 'Yogurt, plain, low fat'],
  cottage: [168114, 'Cottage cheese 1%, no added salt'],
  ricotta: [171248, 'Ricotta, part skim'],
  feta: [173420, 'Feta'],
  parm: [170848, 'Parmesan'],
  mozz: [329370, 'Mozzarella, part skim'],
  goat: [173435, 'Goat cheese, soft'],
  milk: [172205, 'Milk 2%'],
  kefir: [170874, 'Buttermilk, low fat (or kefir)'],
  whey: [173180, 'Whey protein powder'],
  tofu: [172475, 'Tofu, firm'],
  tempeh: [174272, 'Tempeh'],
  edam: [168411, 'Edamame, shelled, frozen'],
  oats: [173904, 'Oats, dry'],
  bran: [168872, 'Oat bran, dry'],
  brice: [169703, 'Brown rice, dry'],
  bulgur: [170688, 'Bulgur, dry'],
  cous: [169699, 'Couscous, dry'],
  quinoa: [168874, 'Quinoa, dry'],
  buck: [170685, 'Buckwheat, dry'],
  millet: [169702, 'Millet, dry'],
  polenta: [169697, 'Cornmeal, whole grain, dry'],
  barley: [170284, 'Pearl barley, dry'],
  wpasta: [169738, 'Whole-wheat pasta, dry'],
  eggn: [169731, 'Egg noodles, dry'],
  ricen: [169742, 'Rice noodles, dry'],
  bread: [172688, 'Whole-wheat bread'],
  rye: [172684, 'Rye bread'],
  pita: [174916, 'Whole-wheat pita bread'],
  crisp: [172739, 'Rye crispbread'],
  flour: [168893, 'Whole-wheat flour'],
  popcorn: [170246, 'Popcorn, air-popped'],
  chick: [173801, 'Chickpeas, canned, drained'],
  black: [175238, 'Black beans, canned, low salt'],
  white_b: [173791, 'White beans, canned, low salt'],
  kidney: [174285, 'Kidney beans, canned, drained'],
  pinto: [174286, 'Pinto beans, canned, drained'],
  lentil: [172420, 'Lentils, dry'],
  rlent: [174284, 'Red lentils, dry'],
  split: [172428, 'Split peas, dry'],
  hummus: [321358, 'Hummus'],
  potato: [170026, 'Potatoes, raw'],
  sweet: [168482, 'Sweet potatoes, raw'],
  corn: [169361, 'Sweetcorn, canned, drained'],
  peas: [170016, 'Peas, frozen'],
  puree: [170460, 'Tomato puree (passata), canned'],
  tomc: [170138, 'Tomatoes, canned'],
  tom: [170457, 'Tomatoes, raw'],
  onion: [170000, 'Onions, raw'],
  spring: [170005, 'Spring onions, raw'],
  leek: [169246, 'Leeks, raw'],
  garlic: [1104647, 'Garlic, raw'],
  ginger: [169231, 'Ginger, raw'],
  pepper: [170108, 'Red peppers, raw'],
  carrot: [170393, 'Carrots, raw'],
  celeriac: [170400, 'Celeriac, raw'],
  parsnip: [2747659, 'Parsnips, raw'],
  beet: [2685576, 'Beetroot, raw'],
  beetc: [169966, 'Beetroot, cooked, drained'],
  mush: [169251, 'Mushrooms, raw'],
  zuc: [169291, 'Zucchini, raw'],
  egg_p: [2685577, 'Aubergine, raw'],
  broc: [747447, 'Broccoli, raw'],
  caul: [2685573, 'Cauliflower, raw'],
  sprout: [2685575, 'Brussels sprouts, raw'],
  gbean: [169962, 'Green beans, frozen'],
  aspar: [168389, 'Asparagus, raw'],
  spin: [168462, 'Spinach, raw'],
  spinf: [169287, 'Spinach, frozen'],
  kale: [323505, 'Kale, raw'],
  cab: [169975, 'White cabbage, raw'],
  rcab: [2346408, 'Red cabbage, raw'],
  savoy: [170388, 'Savoy cabbage, raw'],
  kraut: [169279, 'Sauerkraut'],
  squash: [2685570, 'Butternut squash, raw'],
  pumpkin: [168450, 'Pumpkin puree, canned'],
  cuc: [169225, 'Cucumber, peeled, raw'],
  lettuce: [746769, 'Romaine lettuce, raw'],
  rocket: [169387, 'Rocket (arugula), raw'],
  radish: [169276, 'Radishes, raw'],
  fennel: [2747655, 'Fennel bulb, raw'],
  avo: [171705, 'Avocado, raw'],
  olive: [169094, 'Black olives, canned'],
  caper: [172238, 'Capers, canned'],
  pickle: [324653, 'Pickled cucumbers (dill)'],
  mungs: [169957, 'Mung bean sprouts, raw'],
  apple: [1750340, 'Apples, raw'],
  banana: [173944, 'Bananas, raw'],
  blue: [173950, 'Blueberries, frozen'],
  straw: [168173, 'Strawberries, frozen'],
  rasp: [168209, 'Raspberries, frozen'],
  cherry: [171718, 'Sour cherries, frozen'],
  pear: [169118, 'Pears, raw'],
  peach: [325430, 'Peaches, raw'],
  plum: [169949, 'Plums, raw'],
  mango: [169910, 'Mango, raw'],
  pine: [169124, 'Pineapple, raw'],
  kiwi: [327046, 'Kiwis, raw'],
  orange: [169918, 'Oranges, raw'],
  dates: [168191, 'Dates, dried, pitted'],
  prune: [168162, 'Prunes, dried, pitted'],
  apric: [173941, 'Apricots, dried'],
  almond: [170567, 'Almonds'],
  walnut: [170187, 'Walnuts'],
  hazel: [170581, 'Hazelnuts'],
  cashew: [2515374, 'Cashews, raw'],
  peanut: [172434, 'Peanuts, raw'],
  pist: [2515379, 'Pistachios, raw'],
  pb: [172470, 'Peanut butter, no salt'],
  tahini: [170189, 'Tahini'],
  chia: [170554, 'Chia seeds'],
  flax: [169414, 'Flaxseed'],
  pumps: [170556, 'Pumpkin seeds'],
  sesame: [170150, 'Sesame seeds'],
  cocoa: [169593, 'Cocoa powder, unsweetened'],
  honey: [169640, 'Honey'],
  oil: [171413, 'Olive oil'],
  sesoil: [171016, 'Sesame oil'],
  coco: [170173, 'Coconut milk, canned'],
  soy: [172473, 'Soy sauce, low salt'],
  miso: [172442, 'Miso paste'],
  mustard: [326698, 'Mustard'],
  balsamic: [172241, 'Balsamic vinegar'],
  vinegar: [173469, 'Cider vinegar'],
  lemon: [167747, 'Lemon juice'],
  lime: [168156, 'Lime juice'],
  parsley: [170416, 'Parsley, fresh'],
  dill: [172233, 'Dill, fresh'],
  coriander: [169997, 'Coriander, fresh'],
  basil: [172232, 'Basil, fresh'],
  paprika: [171329, 'Paprika'],
  cumin: [170923, 'Cumin'],
  curry: [170924, 'Curry powder'],
  turmeric: [172231, 'Turmeric'],
  cinnamon: [171320, 'Cinnamon'],
  oregano: [171328, 'Oregano, dried'],
  bakingp: [172804, 'Baking powder'],
  soymilk: [175215, 'Soy milk, unsweetened'],
  water: [173647, 'Water'],
};

/** Ingredients that make a dish meat or fish. */
export const MEAT = 'chx thigh tbreast turkey beef sirloin stew veal porkt porkm lamb rabbit liver'.split(' ');
export const FISH = 'salmon csalmon tuna mackerel sardine cod trout shrimp tilapia herring mussel'.split(' ');

const MEALS: Record<string, MealType> = { b: 'breakfast', m: 'main', s: 'soup', v: 'salad', n: 'snack', d: 'side' };

// name | meal | portions | minutes | keeps | ingredients in grams, raw, for all portions | how
// keeps: E = eat now, N2 = 2 days in the fridge, F3 = 3 days in the fridge or freeze. Rice dishes: F1 (1 day, then freezer).
const RECIPES = `
Overnight oats with berries|b|1|5|N2|oats 60, gyog 150, milk 100, chia 10, rasp 80|Stir everything in a jar. Leave in the fridge overnight, eat cold.
Apple cinnamon overnight oats|b|1|5|N2|oats 60, yog 100, whey 20, milk 120, apple 100, cinnamon 1|Grate the apple, stir it all together, leave in the fridge overnight.
Cocoa banana overnight oats|b|1|5|N2|oats 50, gyog 170, milk 100, banana 80, cocoa 8|Mash half the banana with the cocoa, stir in the rest, leave overnight. Slice the other half on top.
Carrot cake overnight oats|b|1|10|N2|oats 55, gyog 170, milk 100, carrot 70, walnut 8, prune 20, cinnamon 1|Grate the carrot, chop the prunes, stir together, leave overnight. Walnuts on top.
Sour cherry and almond oats|b|1|5|N2|oats 55, gyog 170, milk 80, cherry 120, almond 12|Stir and leave overnight. The cherries thaw into a sauce.
Hot oats with pear and walnuts|b|1|10|E|oats 60, milk 200, whey 20, pear 130, walnut 10, cinnamon 1|Simmer the oats in the milk and 100 ml water for 5 minutes. Off the heat stir in the whey, add pear and walnuts.
Hot oats with blueberries and flax|b|1|10|E|oats 60, milk 200, white 80, blue 100, flax 8|Simmer the oats in the milk and 100 ml water for 5 minutes. Beat in the egg whites and stir over low heat for 2 minutes until thick and steaming. Berries and ground flax on top.
Savoury oats with egg and spinach|b|1|15|E|oats 55, egg 110, spin 80, mush 100, oil 3|Simmer the oats in 250 ml water. Fry the mushrooms, wilt the spinach, top with two eggs cooked until the yolk is firm.
Baked oats with plums|b|4|40|N3|oats 220, egg 165, milk 400, gyog 250, plum 400, almond 30, bakingp 5, cinnamon 3|Mix all but the plums, pour in a dish, press in the plum halves. 180 °C for 30 minutes.
Baked oats with pumpkin|b|4|40|F3|oats 220, egg 165, milk 300, cottage 300, pumpkin 400, prune 80, bakingp 5, cinnamon 4|Blend the egg, milk, cottage cheese and pumpkin, stir in the oats and chopped prunes. 180 °C for 35 minutes. Cut in squares.
Buckwheat porridge with raspberries|b|2|20|E|buck 110, milk 300, gyog 200, rasp 200, hazel 15|Simmer the buckwheat in the milk and 150 ml water for 15 minutes. Yogurt, berries and chopped nuts on top.
Millet porridge with apricots|b|2|25|E|millet 100, milk 350, gyog 200, apric 40, pist 15, cinnamon 1|Simmer the millet with chopped apricots in the milk and 150 ml water for 20 minutes. Yogurt and pistachios on top.
Quinoa breakfast bowl with peach|b|2|20|N2|quinoa 100, gyog 300, peach 300, almond 20, cinnamon 1|Rinse and simmer the quinoa in 220 ml water for 15 minutes, cool. Serve with yogurt, peach and almonds.
Protein bircher with orange|b|1|5|N2|oats 55, gyog 180, orange 150, flax 10, apple 60|Grate the apple, squeeze in half the orange, stir with oats and yogurt, leave overnight. Rest of the orange on top.
Yogurt bowl with berries and oats|b|1|5|E|gyog 250, oats 40, straw 150, almond 12|Toast the oats and almonds in a dry pan for 4 minutes. Spoon over the yogurt and berries.
Yogurt bowl with kiwi and pumpkin seeds|b|1|5|E|gyog 250, kiwi 150, oats 40, pumps 12|Slice the kiwi over the yogurt, oats and seeds on top.
Cottage cheese bowl with peach|b|1|5|E|cottage 200, peach 200, oats 40, walnut 10|Slice the peach over the cottage cheese, toasted oats and walnuts on top.
Skyr-style bowl with pear and hazelnuts|b|1|5|E|gyog 250, pear 170, bran 25, hazel 10, cinnamon 1|Dice the pear, stir the oat bran into the yogurt, top with pear, nuts and cinnamon.
Berry protein smoothie|b|1|5|E|milk 250, whey 25, straw 150, banana 80, oats 30|Blend until smooth.
Green smoothie with kiwi|b|1|5|E|gyog 200, kiwi 120, spin 60, banana 80, oats 30, water 100|Blend until smooth.
Peanut and banana smoothie|b|1|5|E|milk 250, whey 20, banana 100, oats 30, pb 10|Blend until smooth. Add ice for a thicker one.
Mango kefir smoothie|b|1|5|E|kefir 300, whey 25, mango 150, bran 25|Blend until smooth.
Cherry cocoa smoothie|b|1|5|E|milk 250, whey 25, cherry 150, oats 30, cocoa 8|Blend until smooth.
Eggs on rye with tomato|b|1|10|E|egg 110, white 60, rye 60, tom 200, spin 40|Scramble the eggs with the whites over low heat until set. Serve on toasted rye with tomato and spinach.
Mushroom omelette with toast|b|1|15|E|egg 110, white 100, mush 150, onion 40, bread 60, oil 3|Fry the mushrooms and onion, pour in the beaten eggs, cook until set. Toast on the side.
Broccoli omelette with cottage cheese|b|1|15|E|egg 55, white 110, broc 150, cottage 70, rye 55, oil 3|Steam the broccoli for 4 minutes, pour the eggs over it in an oiled pan, spoon in the cottage cheese, cook until set.
Veggie egg muffins with toast|b|4|30|F3|egg 330, white 300, pepper 250, spin 120, onion 100, cottage 200, bread 240|Chop the vegetables, mix with eggs and cottage cheese, fill 12 muffin holes. 180 °C for 20 minutes. Three each with toast.
Shakshuka with chickpeas|b|2|25|E|egg 220, tomc 400, pepper 200, onion 100, chick 200, oil 5, cumin 2, paprika 2|Soften the onion and pepper with the spices, add tomato and chickpeas, simmer 10 minutes. Make four wells, crack in the eggs, cover until set.
Green shakshuka|b|2|25|E|egg 220, spinf 300, leek 150, zuc 200, white_b 200, oil 5, cumin 2|Soften the leek and zucchini, add spinach and beans, season with cumin. Crack the eggs in, cover until set.
Breakfast tortilla with sweet potato|b|2|30|N3|egg 220, white 150, sweet 350, onion 80, spin 80, oil 6|Boil the diced sweet potato for 10 minutes. Fry with the onion, add spinach and eggs, cook covered on low until set.
Avocado toast with cottage cheese|b|1|10|E|bread 80, avo 40, cottage 150, tom 120, lemon 5|Mash the avocado with lemon, spread on toast, cottage cheese and tomato on top.
Tuna and tomato toast|b|1|10|E|bread 80, tuna 80, yog 40, tom 150, cuc 80|Mix the tuna with yogurt and pepper, pile on toast with tomato and cucumber.
Smashed white beans on toast|b|1|10|E|bread 75, white_b 130, tom 120, cottage 80, oil 4, lemon 5|Mash the beans with oil and lemon, spread on toast, tomato and cottage cheese on top.
Ricotta toast with berries|b|1|10|E|bread 75, ricotta 45, gyog 120, rasp 120|Mix the ricotta and yogurt, spread on toast, berries on top.
Sardine toast with cucumber|b|1|5|E|rye 70, sardine 60, cuc 150, radish 60, lemon 5|Mash the sardines with lemon, spread on rye, cucumber and radish on top.
Oat and cottage cheese pancakes|b|2|20|F2|oats 120, cottage 300, egg 110, banana 120, blue 200, bakingp 3, oil 3|Blend all but the berries and oil. Fry small pancakes on medium heat, 3 minutes a side. Warm berries on top.
Banana egg pancakes with yogurt|b|1|15|E|banana 100, egg 110, oats 30, gyog 120, straw 100, oil 2|Mash the banana with eggs and oats, fry small pancakes. Yogurt and berries on top.
Buckwheat pancakes with sour cherries|b|2|25|F2|buck 100, egg 110, milk 180, gyog 250, cherry 250, bakingp 3, oil 4|Grind the buckwheat in a blender, mix with egg, milk and baking powder, rest 10 minutes. Fry thin pancakes. Yogurt and warm cherries on top.
Pumpkin protein pancakes|b|2|20|F2|oats 100, pumpkin 200, egg 110, whey 40, gyog 150, blue 150, bakingp 4, cinnamon 2, oil 3|Blend the oats, pumpkin, egg, whey and baking powder. Fry on medium heat. Yogurt and berries on top.
Polenta with egg and tomato|b|2|25|E|polenta 100, egg 220, tom 300, cottage 150, spin 80, oil 4|Whisk the cornmeal into 500 ml boiling water, stir 12 minutes. Fry the tomatoes, cook the eggs until set, cottage cheese on top.
Breakfast bean bowl|b|2|20|E|black 300, egg 165, white 100, pepper 150, tom 200, corn 80, avo 40, lime 10|Warm the beans, pepper and corn with cumin, scramble the eggs until set. Tomato, avocado and lime on top.
Breakfast barley with apple|b|4|45|N3|barley 200, milk 500, gyog 600, apple 400, walnut 30, cinnamon 4|Simmer the barley in 700 ml water for 30 minutes, add milk and diced apple for 10 more. Yogurt and walnuts on top.
Tofu scramble on toast|b|2|15|E|tofu 250, pepper 150, spin 120, tom 200, bread 120, turmeric 1, oil 4|Crumble the tofu into a hot pan with turmeric and pepper for 5 minutes, add tomato and spinach. Serve on toast.
Turkey and egg breakfast wrap|b|1|15|E|pita 60, tbreast 70, egg 55, spin 40, tom 100, gyog 40|Fry thin strips of turkey for 5 minutes, add the egg and cook until set. Fill the pita with spinach, tomato and yogurt.
Lemon herb chicken with bulgur|m|4|30|F3|chx 650, bulgur 280, zuc 400, pepper 300, onion 150, lemon 40, parsley 30, oil 25|Fry the chicken strips until 74 °C inside, take out. Soften the vegetables, add bulgur and 600 ml water, cover 12 minutes. Stir in chicken, lemon and parsley.
Chicken fajita bowls|m|4|30|F1|chx 650, brice 240, black 500, pepper 400, onion 200, corn 200, lime 30, oil 20, cumin 4, paprika 4|Boil the rice and cool it within an hour if you keep any. Fry the spiced chicken with pepper and onion, add beans and corn. Lime on top.
Chicken cacciatore with polenta|m|4|50|F3|thigh 750, tomc 800, pepper 400, mush 300, onion 200, polenta 220, oil 20, garlic 10|Brown the thighs, soften the vegetables, add tomato, simmer 30 minutes. Whisk the cornmeal into 1 l boiling water, stir 12 minutes.
Chicken paprikash with beans|m|4|45|F3|chx 700, white_b 500, pepper 400, onion 300, puree 300, yog 200, paprika 12, oil 20, bread 200|Soften the onion with the paprika, add chicken, pepper and tomato for 25 minutes. Beans for 5 more, yogurt off the heat. Bread on the side.
Chicken and broccoli noodles|m|2|20|E|chx 320, eggn 140, broc 350, carrot 150, soy 15, ginger 8, garlic 6, sesoil 8, sesame 8|Boil the noodles with the broccoli for the last 3 minutes. Stir-fry the chicken and carrot with ginger and garlic, toss with soy sauce, sesame oil and seeds.
Chicken with lentils and spinach|m|4|45|F3|thigh 650, lentil 280, spinf 400, tomc 400, onion 200, carrot 200, oil 20, cumin 4|Brown the thighs. Soften onion and carrot, add lentils, tomato and 800 ml water, simmer 30 minutes with the chicken. Spinach for the last 5.
Tandoori chicken with chickpeas and rice|m|4|50|F1|chx 700, yog 250, chick 300, brice 220, cuc 300, tom 300, onion 150, curry 12, paprika 6, lemon 20, oil 15|Marinate the chicken in yogurt and spices for 20 minutes. Bake with the chickpeas at 220 °C for 22 minutes. Rice and a cucumber and tomato salad on the side.
Chicken and mushroom barley|m|4|50|F3|thigh 700, barley 260, mush 500, leek 250, carrot 200, oil 20, parsley 20|Brown the thighs, soften the vegetables, add barley and 900 ml water. Cover and simmer 40 minutes. Parsley at the end.
Chicken and cauliflower curry|m|4|40|F3|chx 700, caul 700, chick 400, tomc 400, coco 100, onion 200, spin 150, curry 15, oil 10, pita 200|Soften the onion with the curry, add chicken, cauliflower, tomato and 200 ml water for 20 minutes. Chickpeas, coconut milk and spinach for 5. Pita on the side.
Greek chicken tray with chickpeas|m|4|45|F3|thigh 700, chick 480, pepper 400, zuc 400, onion 200, tom 400, olive 40, lemon 30, oregano 4, oil 20, cous 160|Toss everything but the couscous on a tray, 210 °C for 35 minutes. Pour boiling water over the couscous, cover 5 minutes.
Chicken with sweet potato and kale|m|4|45|N3|chx 700, sweet 800, kale 400, onion 250, garlic 8, oil 28, paprika 4|Roast the sweet potato at 210 °C for 20 minutes, add chicken and onion for 20 more. Toss the kale with oil and roast for the last 5.
Chicken stir-fry with cashews|m|2|20|E|chx 300, pepper 250, broc 250, cashew 25, brice 120, soy 15, ginger 8, garlic 6, oil 6|Boil the rice. Stir-fry the chicken 5 minutes, take out, then the vegetables. Put back with soy sauce, ginger and cashews.
Chicken and bean pita|m|2|20|E|chx 260, pita 140, kidney 150, corn 80, tom 200, lettuce 80, gyog 80, lime 10, paprika 3, oil 5|Fry spiced chicken strips until done, warm the beans and corn. Fill the pitas with salad and yogurt with lime.
Pesto chicken with white beans|m|2|25|N3|chx 300, white_b 300, tom 300, gbean 250, basil 25, parm 10, walnut 10, oil 10, garlic 4|Blend basil, nuts, parmesan, garlic, oil and a splash of water. Fry the chicken, add beans, green beans and tomatoes for 8 minutes. Stir in the pesto off the heat.
One-pot chicken pasta with spinach|m|4|35|F3|chx 650, wpasta 300, spin 250, tom 500, zuc 350, onion 150, parm 30, lemon 20, oil 20|Brown the chicken, soften the vegetables, add small pasta and 900 ml water, simmer until absorbed. Spinach, parmesan and lemon at the end.
Chicken with cabbage and dill|m|4|50|F3|thigh 750, cab 1200, carrot 250, onion 200, puree 300, dill 20, oil 25, polenta 200|Brown the thighs. Cook the shredded cabbage down with onion and carrot, add tomato and chicken, cover 30 minutes. Dill at the end, polenta on the side.
Chicken ostropel with polenta|m|4|45|F3|thigh 750, puree 600, onion 250, garlic 20, pepper 300, polenta 240, oil 20, parsley 20|Brown the thighs, soften onion and pepper, add tomato and 200 ml water, simmer 30 minutes, garlic for the last 5. Polenta from 1.1 l boiling water.
Chicken livers with onion and polenta|m|2|25|E|liver 260, onion 250, apple 150, polenta 110, oil 8, spin 100|Fry the onion and apple soft, add the livers and cook 8 minutes until no longer pink inside. Polenta and spinach on the side. Liver is very rich in vitamin A: not more than once a week, not in pregnancy.
Turkey bolognese with whole-wheat pasta|m|4|45|F3|turkey 500, wpasta 320, tomc 800, puree 300, carrot 250, celeriac 150, onion 200, mush 250, parm 20|Brown the turkey, add finely chopped vegetables, then tomato, simmer 30 minutes. Boil the pasta just firm. Parmesan on top.
Turkey chilli with black beans|m|4|45|F3|turkey 500, black 700, corn 250, tomc 800, pepper 400, onion 250, cumin 6, paprika 6, cocoa 5|Brown the turkey with the onion and spices, add the rest, simmer 30 minutes.
Turkey and zucchini burgers with wedges|m|4|45|N3|turkey 550, zuc 300, onion 80, oats 40, potato 1000, tom 400, lettuce 200, yog 150, oil 10|Grate and squeeze the zucchini, mix with turkey, onion and oats, shape 8 burgers. Bake with potato wedges at 210 °C, wedges 35 minutes, burgers 20. Salad and yogurt on the side.
Turkey stuffed peppers|m|4|60|F1|turkey 500, pepper 1200, brice 180, tomc 500, onion 150, mush 200, parsley 20, yog 200|Half-boil the rice, mix with turkey, onion and mushrooms, fill the peppers. Cover with tomato, 190 °C for 45 minutes. Yogurt on the side.
Turkey breast with quinoa and beans|m|4|35|F3|tbreast 650, quinoa 240, gbean 500, tom 400, onion 150, lemon 30, oil 28, parsley 20|Simmer the quinoa in 500 ml water for 15 minutes. Fry the turkey until 74 °C inside, add green beans and tomato for 8 minutes. Mix with lemon and parsley.
Turkey goulash|m|4|60|N3|tbreast 700, potato 1100, pepper 400, onion 300, puree 300, carrot 200, paprika 12, oil 28, yog 120|Soften the onion with the paprika, add turkey cubes, vegetables, tomato and 700 ml water. Simmer 40 minutes. Yogurt on top.
Turkey koftas with bulgur salad|m|4|35|F3|turkey 550, bulgur 240, tom 400, cuc 400, parsley 50, onion 120, lemon 40, yog 250, cumin 4|Mix the turkey with half the onion and cumin, shape, bake at 210 °C for 16 minutes. Soak the bulgur, mix with the vegetables, parsley and lemon. Yogurt on the side. Freeze only the koftas.
Turkey with chestnut mushrooms and buckwheat|m|4|35|F3|tbreast 650, buck 280, mush 600, leek 250, yog 200, mustard 15, oil 25, parsley 15|Boil the buckwheat 15 minutes. Fry the turkey strips, then mushrooms and leek. Off the heat stir in yogurt and mustard.
Turkey and lentil meatloaf|m|4|65|F3|turkey 450, rlent 160, oats 50, carrot 200, onion 150, egg 55, puree 250, gbean 600, potato 600|Boil the lentils 10 minutes and drain. Mix with turkey, grated carrot, onion, oats and egg. Tomato on top, 190 °C for 45 minutes, until 74 °C inside. Boiled potatoes and green beans on the side; freeze only the meatloaf.
Turkey sarmale, light|m|4|120|F1|turkey 550, savoy 1200, brice 150, onion 250, puree 400, carrot 150, yog 200, polenta 120, dill 15|Scald the cabbage leaves. Mix turkey, rice, onion, carrot and dill, roll in the leaves, cover with tomato and water, 170 °C for 90 minutes. Polenta and yogurt on the side.
Beef ragu with lentils and pasta|m|4|50|F3|beef 450, lentil 140, wpasta 260, tomc 800, carrot 250, onion 200, celeriac 150, oil 8|Brown the beef with the vegetables, add lentils, tomato and 400 ml water, simmer 35 minutes. Boil the pasta just firm and mix.
Beef and broccoli with rice|m|2|25|E|sirloin 300, broc 450, brice 130, soy 18, ginger 8, garlic 8, oil 8, spring 40|Boil the rice. Sear thin beef strips for 2 minutes, take out. Stir-fry broccoli with ginger and garlic and a splash of water, put the beef back with soy sauce.
Beef stew with root vegetables|m|4|120|F3|stew 750, carrot 400, parsnip 300, celeriac 400, onion 250, puree 250, barley 160, oil 15|Brown the beef, add vegetables, tomato and 1.2 l water, simmer 75 minutes. Add the barley for the last 35.
Beef goulash with beans|m|4|110|F3|stew 700, kidney 480, pepper 500, onion 400, puree 300, paprika 15, oil 15, bread 200|Soften the onion with the paprika, add beef, tomato and 700 ml water, simmer 90 minutes. Pepper and beans for the last 20. Bread on the side.
Beef stuffed zucchini|m|4|50|F3|beef 600, zuc 1400, bulgur 160, tomc 500, onion 150, mozz 50, parsley 15, oil 8|Halve and hollow the zucchini. Brown the beef with onion and the chopped flesh, mix with soaked bulgur and tomato, fill. Mozzarella on top, 200 °C for 25 minutes.
Beef and cabbage skillet|m|4|35|F3|beef 650, cab 1000, carrot 300, onion 200, puree 300, white_b 480, paprika 6, oil 8|Brown the beef with onion and paprika, add shredded cabbage and carrot for 15 minutes, then tomato and beans for 10.
Steak with white bean mash|m|2|20|E|sirloin 320, white_b 480, spin 250, tom 250, garlic 6, lemon 15, oil 8|Sear the steak to 63 °C inside, rest it 3 minutes. Warm and mash the beans with garlic, lemon and oil. Wilt the spinach, tomatoes on the side.
Beef kofta with chickpea salad|m|4|30|F3|beef 600, chick 480, cuc 400, tom 400, parsley 40, onion 120, lemon 40, yog 250, cumin 5, pita 200, oil 10|Mix beef, half the onion and cumin, shape, grill until 71 °C inside. Toss the salad. Yogurt and pita on the side. Freeze only the koftas.
Beef bean burgers|m|4|30|F3|beef 450, kidney 300, oats 40, onion 80, bread 210, lettuce 200, tom 400, pickle 40, yog 100, mustard 12|Mash the beans, mix with beef, oats and onion, shape 4 burgers. Fry until 71 °C inside. Serve on toast with salad.
Shepherd's pie with sweet potato|m|4|65|F3|beef 600, sweet 900, peas 250, carrot 300, onion 200, puree 250, mush 250, milk 60|Brown the beef with onion, carrot and mushrooms, add tomato and peas for 15 minutes. Mashed sweet potato on top, 200 °C for 25 minutes.
Beef moussaka, light|m|4|75|F3|beef 550, egg_p 900, potato 500, tomc 500, onion 200, yog 300, egg 110, parm 12, oil 14, cinnamon 1|Roast the aubergine and potato slices for 20 minutes. Brown the beef with onion, tomato and cinnamon. Layer, pour over yogurt beaten with egg and parmesan, 190 °C for 30 minutes.
Pork tenderloin with cabbage and apple|m|4|40|N3|porkt 700, cab 900, apple 300, onion 150, potato 800, mustard 12, vinegar 15, oil 28|Sear the pork, roast at 200 °C to 63 °C inside, about 18 minutes, rest 3. Braise cabbage, apple and onion with vinegar. Boiled potatoes and mustard on the side.
Pork stir-fry with pepper and rice|m|2|25|E|porkt 300, pepper 350, onion 80, pine 120, brice 120, soy 16, ginger 8, oil 8|Boil the rice. Stir-fry the pork strips until cooked through, add vegetables and pineapple, then soy sauce and ginger.
Pork and white bean casserole|m|4|60|F3|porkt 650, white_b 720, tomc 600, carrot 300, onion 200, leek 200, oil 20, oregano 3, bread 160|Brown the pork cubes, soften the vegetables, add tomato and 200 ml water, simmer 35 minutes, beans for the last 10. Bread on the side.
Pork with sauerkraut and potatoes|m|4|60|N3|porkt 700, kraut 280, cab 600, onion 200, potato 1000, puree 200, paprika 6, oil 25|Rinse the sauerkraut. Brown the pork with onion and paprika, add cabbage, kraut, tomato and 300 ml water, 40 minutes. Boiled potatoes on the side.
Lean pork meatballs in tomato sauce|m|4|45|F3|porkm 650, oats 50, egg 55, onion 150, puree 800, carrot 250, bulgur 200, dill 15, oil 10|Mix pork, oats, egg and half the onion, bake 20 meatballs at 200 °C for 18 minutes. Simmer the sauce, add the meatballs. Bulgur on the side.
Pork larb-style lettuce bowls|m|2|20|E|porkm 320, lettuce 250, brice 120, carrot 120, spring 40, lime 30, coriander 20, soy 12, peanut 15, oil 4|Boil the rice. Fry the pork dry and crisp, season with soy and lime. Serve on lettuce with carrot, herbs and peanuts.
Pork and barley stuffed cabbage bake|m|4|70|F3|porkm 600, cab 1000, barley 200, puree 600, onion 200, carrot 200, yog 200, dill 15, oil 10|Half-boil the barley. Brown the pork with onion and carrot. Layer with scalded shredded cabbage and tomato, 180 °C for 45 minutes. Yogurt on top.
Lamb with lentils and mint|m|4|60|F3|lamb 600, lentil 280, carrot 300, onion 200, tomc 400, spin 200, cumin 5, oil 15|Brown the lamb cubes, add vegetables, lentils, tomato and 900 ml water. Simmer 45 minutes. Spinach at the end, fresh mint if you have it.
Lamb and vegetable couscous|m|4|70|F3|lamb 600, cous 220, chick 240, zuc 400, carrot 300, squash 300, onion 150, apric 40, cumin 4, cinnamon 1, oil 12|Brown the lamb, add onion, carrot, spices and 700 ml water, 40 minutes. Rest of the vegetables, chickpeas and apricots for 15. Couscous on the side.
Rabbit stew with vegetables|m|4|80|N3|rabbit 750, potato 800, carrot 300, onion 250, mush 300, puree 200, oil 12, mustard 10|Brown the rabbit, add onion, carrot, tomato, mustard and 700 ml water, simmer 45 minutes. Potatoes and mushrooms for 20 more.
Veal with peas and carrots|m|4|50|N3|veal 700, peas 500, carrot 400, onion 200, puree 200, potato 700, dill 15, oil 25|Brown the veal cubes with the onion, add carrot, tomato and 500 ml water, 25 minutes. Potatoes for 15, peas and dill for the last 5.
Baked salmon with potatoes and green beans|m|2|35|E|salmon 240, potato 450, gbean 350, lemon 15, dill 8, yog 60|Boil the potatoes. Bake the salmon with lemon at 200 °C for 14 minutes, to 63 °C inside. Steam the beans. Yogurt with dill on top.
Salmon with lentils and spinach|m|2|30|E|salmon 220, lentil 130, spin 250, tom 200, onion 80, mustard 8, lemon 10|Boil the lentils 25 minutes. Pan-fry the salmon, 4 minutes a side. Toss the lentils with the vegetables, mustard and lemon.
Salmon rice bowl with edamame|m|2|25|E|salmon 200, brice 120, edam 150, cuc 200, carrot 120, soy 10, lime 10, sesame 5|Boil the rice. Bake the salmon at 200 °C for 12 minutes, flake it over the rice with the vegetables, soy sauce, lime and sesame.
Salmon and broccoli pasta|m|2|25|E|salmon 180, wpasta 140, broc 350, gyog 80, lemon 15, dill 8, garlic 4|Boil the pasta with the broccoli for the last 4 minutes. Pan-fry the salmon, flake it in with yogurt, lemon, garlic and dill off the heat.
Canned salmon cakes with salad|m|2|30|N2|csalmon 200, potato 350, egg 55, oats 30, spring 30, lettuce 150, tom 200, yog 80, lemon 10, oil 10|Mash the boiled potato with the rest of the cake ingredients, shape 6 cakes, fry 4 minutes a side. Salad and yogurt on the side.
Trout with fennel and potatoes|m|2|40|E|trout 300, fennel 300, potato 450, orange 150, lemon 10, oil 8|Roast fennel and potato slices at 200 °C for 25 minutes. Lay the trout on top with orange slices for 12 more.
Trout with polenta and garlic sauce|m|2|30|E|trout 300, polenta 110, garlic 8, yog 80, tom 250, lettuce 100, lemon 10|Bake the trout at 200 °C for 14 minutes. Polenta from 550 ml boiling water. Mix the garlic with yogurt and a little water. Salad on the side.
Cod in tomato and pepper sauce|m|2|30|E|cod 360, tomc 400, pepper 250, onion 100, bulgur 110, olive 20, oil 12, parsley 10|Soften the onion and pepper, add tomato and olives for 10 minutes. Lay the cod in, cover 8 minutes until it flakes. Bulgur on the side.
Cod with chickpeas and spinach|m|2|25|E|cod 340, chick 300, spin 300, tomc 300, onion 100, paprika 3, oil 12|Soften the onion with paprika, add tomato, chickpeas and spinach. Cod on top, cover 8 minutes.
Baked cod with oat crust and peas|m|2|30|E|cod 360, oats 40, parsley 15, lemon 15, oil 12, peas 300, potato 400|Mix the oats, parsley, lemon and oil, press on the cod. 200 °C for 14 minutes. Mashed peas and boiled potatoes on the side.
Fish tacos with cabbage slaw|m|2|25|E|tilapia 340, pita 130, rcab 250, carrot 100, gyog 80, lime 20, avo 60, coriander 10, paprika 3, oil 5|Rub the fish with paprika, fry 3 minutes a side. Toss the slaw with yogurt and lime. Fill the pitas.
Tilapia with mango salsa and rice|m|2|25|E|tilapia 340, brice 130, mango 200, pepper 150, spring 30, lime 20, black 200, oil 10|Boil the rice. Fry the fish 3 minutes a side. Mix mango, pepper, onion and lime. Beans on the side.
Cod and potato stew|m|4|40|N2|cod 700, potato 800, leek 250, carrot 250, tomc 600, fennel 200, oil 28, parsley 15|Soften the leek, carrot and fennel, add potato, tomato and 600 ml water for 18 minutes. Fish for the last 8.
Mackerel with beetroot and potato salad|m|2|35|E|mackerel 200, beetc 250, potato 400, yog 100, apple 100, mustard 8, dill 8|Grill the mackerel 5 minutes a side. Toss warm potato, beetroot and apple with yogurt, mustard and dill.
Mackerel with tomato and beans|m|2|25|E|mackerel 180, white_b 300, tom 350, onion 80, spin 150, lemon 15|Grill the mackerel 5 minutes a side. Warm the beans with tomato, onion and spinach. Lemon on top.
Herring with apple and rye|m|2|15|E|herring 220, apple 200, yog 150, onion 40, rye 100, beet 200, dill 8|Grill the herring 4 minutes a side. Stir apple, onion and dill into the yogurt. Serve with boiled or grated beetroot and rye.
Sardine pasta with tomato|m|2|20|E|sardine 120, wpasta 150, tomc 400, garlic 6, spin 200, caper 6, lemon 10|Simmer the tomato with garlic and capers, add sardines and spinach. Toss with the pasta.
Tuna and white bean pasta|m|2|20|N2|tuna 200, wpasta 130, white_b 200, tom 300, rocket 80, lemon 15, oil 12|Boil the pasta. Toss with warm beans, tuna, tomato, rocket, lemon and oil.
Tuna pasta bake|m|4|45|F3|tuna 400, wpasta 300, broc 500, corn 150, puree 500, milk 300, flour 25, mozz 60, onion 150, oil 8|Boil pasta and broccoli until just firm. Cook onion, flour and milk to a sauce, add tomato, tuna and corn. Mix, cheese on top, 200 °C for 20 minutes.
Tuna fried rice|m|2|20|E|tuna 180, brice 130, egg 110, peas 150, carrot 120, spring 40, soy 12, oil 8|Use rice cooked and cooled the day before. Fry the vegetables, push aside, scramble the eggs until set, add rice, tuna and soy sauce. Heat until steaming.
Shrimp stir-fry with rice noodles|m|2|20|E|shrimp 340, ricen 120, pepper 200, broc 250, mungs 150, soy 12, lime 20, ginger 8, garlic 6, oil 12, peanut 15|Soak the noodles. Stir-fry the vegetables, add the shrimp until pink and firm, then noodles, soy and lime. Peanuts on top.
Shrimp with tomato and feta bulgur|m|2|25|E|shrimp 340, tomc 400, bulgur 120, onion 80, spin 150, feta 30, oil 8, oregano 2|Simmer tomato, onion and oregano for 10 minutes, add the shrimp for 4 until pink and firm. Bulgur on the side, a little feta on top.
Shrimp and quinoa pilaf|m|2|25|E|shrimp 340, quinoa 130, zuc 250, peas 150, lemon 20, parsley 15, garlic 5, oil 10|Simmer the quinoa 15 minutes. Fry zucchini and garlic, add shrimp and peas for 4 minutes, mix with lemon and parsley.
Mussels in tomato broth|m|2|25|E|mussel 300, tomc 500, onion 100, white_b 200, garlic 8, parsley 15, potato 350, oil 8|Simmer tomato, onion, garlic and beans for 10 minutes, add the mussels, cover until open; throw away any that stay shut. Boiled potatoes for the sauce.
Oven fish with ratatouille|m|2|45|E|cod 360, egg_p 300, zuc 300, pepper 200, tomc 400, onion 100, oil 14, cous 110|Roast the vegetables with the oil at 210 °C for 25 minutes, stir in tomato, lay the fish on top for 12 more. Couscous on the side.
Lentil bolognese|m|4|45|F3|lentil 320, wpasta 240, tomc 800, puree 300, carrot 300, mush 300, onion 200, celeriac 150, parm 40, oil 20|Soften the vegetables, add lentils, tomato and 500 ml water, simmer 30 minutes. Pasta just firm, parmesan on top.
Red lentil dal with spinach|m|4|35|F3|rlent 360, tomc 600, spinf 400, onion 200, coco 80, curry 15, ginger 15, garlic 12, oil 15, yog 400, pita 200|Soften the onion with the spices, add lentils, tomato and 900 ml water for 20 minutes. Spinach and coconut milk for 5. Yogurt and pita on the side.
Chana masala|m|4|35|F3|chick 740, tomc 800, onion 300, ginger 15, garlic 12, curry 15, spin 300, oil 15, yog 500, pita 100|Soften the onion with the spices, add tomato and chickpeas, simmer 20 minutes. Spinach at the end. Yogurt and pita on the side.
Three-bean chilli|m|4|40|F3|kidney 240, black 500, pinto 330, tomc 800, pepper 400, onion 250, corn 150, cumin 6, paprika 6, cocoa 6, oil 12, gyog 400|Soften the onion and pepper with the spices, add the rest but the yogurt, simmer 25 minutes. Yogurt on top.
Tofu stir-fry with rice|m|2|25|E|tofu 300, brice 120, broc 300, pepper 200, soy 18, ginger 8, garlic 6, sesame 5|Boil the rice. Dry the tofu, fry until golden, take out. Stir-fry the vegetables, put the tofu back with soy, ginger and garlic.
Tofu and vegetable curry|m|4|35|F3|tofu 600, caul 500, peas 300, tomc 500, coco 50, onion 200, curry 15, chick 300, oil 8, spin 200|Soften the onion with the curry, add cauliflower and tomato with 250 ml water for 15 minutes. Tofu, chickpeas, peas, spinach and coconut milk for 8.
Baked tofu with sesame greens and noodles|m|2|30|E|tofu 280, eggn 110, kale 200, gbean 200, soy 16, honey 6, sesame 8, lime 10|Toss the tofu in half the soy and the honey, bake at 210 °C for 22 minutes. Stir-fry the greens, toss with noodles, lime and sesame.
Tempeh with peanut noodles|m|2|25|E|tempeh 200, wpasta 100, carrot 150, rcab 200, pb 12, soy 14, lime 20, ginger 6|Fry the tempeh slices 3 minutes a side. Thin the peanut butter with soy, lime, ginger and hot water. Toss with pasta and raw vegetables.
Black bean and sweet potato bowls|m|4|40|F3|black 900, sweet 800, corn 200, pepper 300, onion 150, lime 30, cottage 600, avo 120, cumin 5, oil 10|Roast sweet potato, pepper and onion with cumin at 210 °C for 25 minutes. Warm the beans and corn. Cottage cheese, avocado and lime on top, fresh each day.
Vegetable lasagne with cottage cheese|m|4|70|F3|wpasta 260, cottage 700, spinf 500, zuc 500, puree 700, mush 300, onion 150, mozz 80, egg 55, oil 8|Fry mushrooms, zucchini and onion. Mix cottage cheese, spinach and egg. Layer with lasagne sheets and tomato, mozzarella on top, 190 °C for 40 minutes.
Aubergine parmigiana, light|m|4|65|F3|egg_p 1200, puree 800, cottage 600, mozz 100, white_b 480, bread 160, basil 20, oil 15, garlic 8|Roast aubergine slices at 210 °C for 25 minutes. Layer with tomato, beans and cottage cheese, mozzarella on top, 190 °C for 25 minutes. Bread on the side.
Stuffed peppers with quinoa and beans|m|4|60|F3|pepper 1200, quinoa 200, black 700, corn 150, tomc 500, onion 150, mozz 80, cottage 400, cumin 5|Simmer the quinoa 12 minutes, mix with beans, corn, onion and cottage cheese, fill the peppers. Tomato around, cheese on top, 190 °C for 40 minutes.
Mushroom and barley risotto|m|4|55|F3|barley 280, mush 700, leek 250, peas 350, parm 60, cottage 500, oil 15, parsley 15|Fry the mushrooms and leek, add barley and 1.1 l water bit by bit for 40 minutes. Peas for 5, then parmesan and blended cottage cheese off the heat.
Spinach and ricotta polenta bake|m|4|50|F3|polenta 240, spinf 600, cottage 700, egg 165, tomc 500, parm 30, onion 150, oil 10|Cook the polenta in 1.1 l water. Mix spinach, cottage cheese and egg. Layer in a dish with tomato, parmesan on top, 190 °C for 30 minutes.
Mamaliga with cottage cheese and egg|m|2|25|E|polenta 130, cottage 350, egg 110, yog 100, tom 300, cuc 200|Whisk the cornmeal into 650 ml boiling water, stir 12 minutes. Top with cottage cheese, a firmly cooked egg and yogurt. Salad on the side.
Chickpea and vegetable couscous|m|4|35|F3|chick 700, cous 220, carrot 300, zuc 400, squash 400, tomc 400, onion 150, cumin 5, oil 12, gyog 500|Simmer the vegetables with spices, tomato and 400 ml water for 20 minutes, chickpeas for 5. Couscous and yogurt on the side.
Falafel bake with tahini yogurt|m|4|45|F3|chick 720, onion 120, parsley 50, oats 60, garlic 10, cumin 6, oil 15, gyog 500, tahini 25, tom 400, cuc 400, pita 160|Pulse chickpeas, onion, herbs, oats and spices, shape 16, brush with oil, 200 °C for 25 minutes. Salad, pita, and yogurt mixed with tahini.
Egg and vegetable fried rice|m|2|20|E|egg 220, white 100, brice 130, peas 200, carrot 150, spring 50, soy 14, ginger 6, oil 5|Use rice cooked and cooled the day before. Scramble the eggs until set, take out. Fry the vegetables, add rice, soy and egg, heat until steaming.
Spanish omelette with salad|m|2|35|N3|egg 220, white 200, potato 450, onion 150, lettuce 150, tom 250, oil 10|Boil sliced potatoes 8 minutes. Mix with soft onion and the eggs, cook covered on low until set. Salad on the side.
Vegetable frittata with feta|m|4|40|N3|egg 330, white 400, broc 400, pepper 300, spin 200, onion 150, feta 60, potato 800, oil 12|Fry the vegetables, pour over the eggs, crumble the feta. 180 °C for 20 minutes until set. Roast potatoes on the side.
Bean and mushroom stroganoff|m|4|35|F3|white_b 600, mush 700, onion 200, gyog 500, paprika 8, mustard 12, buck 240, oil 18, parsley 15|Boil the buckwheat 15 minutes. Fry mushrooms and onion with paprika, add beans and 200 ml water. Off the heat stir in yogurt and mustard.
Baked beans with tomato and rye|m|4|45|F3|white_b 900, tomc 800, onion 250, carrot 250, paprika 6, rye 110, cottage 600, oil 12, oregano 3|Soften the onion and carrot with paprika, add beans and tomato, bake at 180 °C for 30 minutes. Rye bread and cottage cheese on the side.
Lentil moussaka|m|4|75|F3|lentil 260, egg_p 900, potato 500, tomc 600, onion 200, gyog 500, egg 110, parm 30, cinnamon 1, oil 15|Boil the lentils 20 minutes, mix with onion, tomato and cinnamon. Layer with roasted aubergine and potato, yogurt beaten with egg and parmesan on top, 190 °C for 30 minutes.
Pasta with peas and cottage cheese sauce|m|2|15|E|wpasta 150, peas 250, cottage 300, spin 150, lemon 15, parm 10, garlic 4|Blend the cottage cheese with lemon, garlic and hot pasta water. Toss with the pasta, peas and spinach. Parmesan on top.
Cauliflower and chickpea tray bake|m|4|40|F3|caul 1000, chick 720, onion 200, sweet 500, curry 12, oil 20, gyog 600, coriander 15, lemon 20|Toss the vegetables and chickpeas with curry and oil, 210 °C for 30 minutes. Yogurt with lemon and coriander on top.
Chicken noodle soup|s|4|50|F3|chx 550, eggn 160, carrot 350, celeriac 250, parsnip 200, onion 150, parsley 20, oil 8, water 1600|Simmer the chicken with the vegetables for 30 minutes, shred it. Noodles for the last 6 minutes.
Chicken ciorba with lemon|s|4|60|F3|thigh 600, carrot 300, celeriac 250, pepper 200, onion 150, potato 400, lemon 60, parsley 20, yog 150, water 1500, bread 160|Simmer the chicken 25 minutes, add vegetables for 20 more. Shred the chicken, sour with lemon, yogurt off the heat. Bread on the side.
Meatball soup (ciorba de perisoare)|s|4|60|F1|turkey 480, brice 50, carrot 300, celeriac 200, pepper 200, onion 200, tomc 400, dill 15, lemon 40, egg 55, water 1500, bread 160|Mix the turkey with rice, half the onion, egg and dill, roll small balls. Simmer the vegetables 15 minutes, add the meatballs for 25. Sour with lemon.
Beef and vegetable ciorba|s|4|110|F3|stew 600, carrot 300, celeriac 250, gbean 300, potato 500, tomc 400, onion 150, lemon 50, parsley 20, water 1700, bread 120|Simmer the beef 70 minutes, skim. Vegetables for 25 more. Sour with lemon, parsley at the end.
Bean soup with smoked paprika|s|4|45|F3|white_b 1000, carrot 300, onion 250, pepper 250, celeriac 200, tomc 400, paprika 10, oil 12, water 900, tbreast 300|Soften the vegetables with the paprika, add diced turkey, beans, tomato and water, simmer 25 minutes. Mash a few beans to thicken.
Lentil soup with carrot and cumin|s|4|40|F3|rlent 340, carrot 500, onion 200, tomc 400, cumin 6, lemon 30, oil 12, water 1300, gyog 300|Soften onion and carrot with cumin, add lentils, tomato and water for 20 minutes. Blend half. Lemon and yogurt on top.
Split pea soup with turkey|s|4|75|F3|split 320, tbreast 350, carrot 300, leek 200, celeriac 200, oil 10, water 1600|Simmer the peas with the vegetables for 50 minutes, add diced turkey for the last 15.
Minestrone with beans|s|4|45|F3|white_b 480, kidney 240, wpasta 120, zuc 300, carrot 250, savoy 300, tomc 800, onion 150, parm 40, oil 12, water 900, chx 250|Soften the vegetables, add diced chicken, tomato and water for 20 minutes. Beans and small pasta for 10. Parmesan on top.
Pumpkin and red lentil soup|s|4|35|F3|squash 900, rlent 280, onion 200, carrot 200, ginger 15, curry 8, oil 10, water 1100, gyog 400, pumps 24|Simmer everything but the yogurt and seeds for 25 minutes, blend. Yogurt and seeds on top.
Broccoli and white bean soup|s|4|30|F3|broc 900, white_b 720, leek 200, potato 200, water 800, gyog 400, parm 25, oil 8, bread 120|Simmer the vegetables and beans for 15 minutes, blend smooth. Yogurt off the heat, parmesan on top, toast on the side.
Tomato and red lentil soup|s|4|35|F3|tomc 1200, rlent 280, onion 200, carrot 250, garlic 10, basil 20, oil 12, water 700, cottage 400, bread 120|Simmer everything but the basil and cottage cheese for 25 minutes, blend. Basil on top, cottage cheese on toast on the side.
Fish soup with vegetables|s|4|40|N2|cod 600, carrot 300, potato 500, fennel 200, tomc 500, onion 150, lemon 40, dill 15, oil 16, water 1000, bread 160|Simmer the vegetables 20 minutes, add the fish in chunks for 7. Lemon and dill at the end.
Chicken and corn chowder|s|4|40|N3|chx 550, corn 350, potato 500, leek 200, carrot 200, milk 600, oil 10, water 500|Soften the leek and carrot, add chicken, potato and water for 20 minutes. Corn and milk for 5, blend a third of it. Do not freeze: the potato and milk split.
Beetroot soup with beef (borscht)|s|4|100|F3|stew 550, beet 600, cab 400, carrot 250, onion 150, puree 200, white_b 240, vinegar 20, dill 15, yog 200, water 1500|Simmer the beef 60 minutes. Add the grated beetroot, carrot, onion and tomato for 20, cabbage and beans for 10. Vinegar, dill and yogurt on top.
Mexican chicken and bean soup|s|4|35|F3|chx 550, black 600, corn 200, tomc 800, pepper 250, onion 150, lime 30, cumin 5, paprika 4, avo 80, water 700, oil 6|Simmer everything but the lime and avocado for 25 minutes, shred the chicken. Lime and avocado on top.
Miso soup with tofu and noodles|s|2|15|E|tofu 250, eggn 100, mush 200, spin 150, spring 40, miso 24, ginger 6, water 900|Boil the noodles and mushrooms in the water. Tofu and spinach for 2 minutes. Off the heat stir in the miso.
Turkey and barley soup|s|4|60|F3|tbreast 500, barley 200, carrot 300, mush 300, celeriac 200, leek 150, parsley 15, oil 14, water 1700|Soften the vegetables, add barley and water for 25 minutes, turkey cubes for 15 more.
Cabbage and bean soup|s|4|45|F3|cab 800, white_b 600, carrot 250, onion 200, tomc 500, porkt 350, paprika 6, dill 15, oil 10, water 1100|Brown the pork cubes, soften the vegetables, add tomato and water for 25 minutes, beans for 5. Dill at the end.
Pea and mint soup with cottage cheese|s|2|20|N2|peas 500, leek 150, potato 150, water 600, cottage 300, oil 4, lemon 10|Simmer the vegetables 12 minutes, blend. Cottage cheese and lemon on top, mint if you have it.
Spicy chickpea soup|s|4|35|F3|chick 720, tomc 800, onion 200, carrot 250, spin 250, cumin 5, paprika 5, lemon 30, oil 10, water 800, gyog 400|Soften the onion and carrot with the spices, add chickpeas, tomato and water for 20 minutes. Spinach and lemon at the end, yogurt on top.
Mushroom soup with buckwheat|s|4|40|F3|mush 900, buck 160, leek 200, carrot 200, white_b 480, gyog 300, parsley 15, oil 14, water 1200|Fry the mushrooms and leek well, add carrot, buckwheat and water for 18 minutes. Beans for 5, yogurt off the heat.
Chicken Caesar, light|v|2|20|E|chx 300, lettuce 300, gyog 100, parm 15, bread 100, lemon 15, mustard 8, garlic 3, oil 8, white_b 150|Grill the chicken. Mix yogurt, parmesan, lemon, mustard and garlic for the dressing. Toast bread cubes with the oil.
Greek salad with chicken and chickpeas|v|2|20|E|chx 280, chick 200, cuc 300, tom 300, pepper 150, onion 40, olive 20, feta 25, oil 8, vinegar 10, oregano 1|Grill the chicken, slice over the vegetables and chickpeas. Feta, olives, oil, vinegar and oregano on top.
Tuna Nicoise|v|2|25|E|tuna 180, egg 110, potato 400, gbean 250, tom 250, lettuce 100, olive 20, mustard 6, oil 10, vinegar 10|Boil potatoes, beans and eggs. Arrange with tuna and salad. Mustard, oil and vinegar dressing.
Tuna and bean salad|v|2|10|N2|tuna 210, white_b 380, onion 50, tom 250, parsley 25, lemon 20, oil 14|Mix it all, dress with lemon and oil.
Quinoa tabbouleh with chicken|v|2|30|N3|chx 280, quinoa 120, parsley 60, tom 300, cuc 200, lemon 30, oil 10, spring 30|Simmer and cool the quinoa. Mix with chopped herbs and vegetables, lemon and oil. Grilled chicken on top.
Lentil and beetroot salad with goat cheese|v|2|30|N3|lentil 160, beetc 300, rocket 80, goat 30, walnut 10, balsamic 15, orange 150, cottage 150|Boil and cool the lentils. Toss with beetroot, orange and rocket. Goat cheese, cottage cheese and walnuts on top.
Buckwheat salad with roasted vegetables|v|2|40|N3|buck 130, zuc 250, pepper 250, onion 100, cottage 300, oil 10, lemon 15, pumps 12|Roast the vegetables at 210 °C for 25 minutes. Boil the buckwheat 15. Toss with lemon, cottage cheese and seeds on top.
Salmon salad with potatoes and dill|v|2|30|E|salmon 220, potato 400, cuc 250, lettuce 150, yog 100, dill 10, lemon 15, gbean 200|Bake the salmon at 200 °C for 12 minutes, flake over warm potato, beans and salad. Yogurt, dill and lemon dressing.
Shrimp and avocado salad|v|2|20|E|shrimp 320, avo 80, mango 150, lettuce 200, cuc 200, quinoa 90, lime 25, coriander 10|Simmer the quinoa. Fry the shrimp until pink and firm. Toss all with lime and coriander.
Turkey cobb salad|v|2|20|E|tbreast 260, egg 110, lettuce 250, tom 250, corn 100, avo 60, gyog 80, lemon 10, mustard 5, bread 80|Grill the turkey, boil the eggs hard. Arrange over the salad with a yogurt, lemon and mustard dressing.
Steak salad with roasted peppers|v|2|25|E|sirloin 300, rocket 120, pepper 300, potato 400, tom 200, balsamic 15, oil 8, onion 40|Roast the potato and pepper at 210 °C for 25 minutes. Sear the steak to 63 °C inside, rest 3 minutes, slice over the salad.
Chickpea and egg salad|v|2|15|N2|chick 300, egg 165, cuc 200, tom 250, spring 30, parsley 20, gyog 120, lemon 15, rye 60|Boil the eggs hard, chop. Mix with chickpeas and vegetables, yogurt and lemon dressing. Rye on the side.
Asian chicken slaw|v|2|20|N2|chx 320, rcab 250, cab 250, carrot 150, edam 120, soy 12, lime 20, sesoil 6, sesame 8, honey 5|Poach the chicken 14 minutes, shred. Toss with the vegetables and dressing.
Mexican bean salad with turkey|v|2|15|N2|tbreast 260, black 350, corn 120, pepper 200, tom 200, lime 25, coriander 10, avo 50, cumin 2|Fry the turkey strips with cumin. Toss with everything else.
Mackerel and potato salad|v|2|25|E|mackerel 160, potato 400, gbean 250, radish 100, yog 120, mustard 8, lemon 10, lettuce 100|Grill and flake the mackerel. Toss warm potatoes and beans with yogurt, mustard and lemon.
Warm lentil salad with egg|v|2|30|N2|lentil 160, egg 165, spin 150, tom 200, onion 60, carrot 120, mustard 8, vinegar 12, oil 8|Boil the lentils 25 minutes. Toss warm with vegetables and dressing, firmly cooked eggs on top.
Couscous salad with tuna|v|2|15|N2|cous 120, tuna 200, cuc 200, tom 250, pepper 150, lemon 25, parsley 20, oil 10, chick 120|Pour 150 ml boiling water over the couscous, cover 5 minutes, cool. Toss with the rest.
Barley salad with chicken and apple|v|2|40|N3|barley 130, chx 280, apple 150, rocket 80, celeriac 100, yog 100, lemon 15, walnut 12|Boil the barley 30 minutes and cool. Grill the chicken. Toss with grated celeriac, apple and yogurt dressing.
Burrito bowl with beef|v|2|25|E|beef 260, black 250, brice 100, lettuce 150, tom 250, corn 80, gyog 80, lime 15, cumin 3, paprika 3|Boil the rice. Brown the beef with the spices, add beans. Build the bowls, yogurt and lime on top.
Poke-style tuna bowl|v|2|20|E|tuna 200, brice 130, edam 120, cuc 200, carrot 120, mango 120, avo 50, soy 10, lime 15, sesame 5|Boil the rice, cool a little. Canned tuna, vegetables and mango on top, soy and lime dressing.
Falafel-style chickpea bowl|v|2|15|E|chick 350, bulgur 80, cuc 250, tom 250, rcab 150, gyog 220, lemon 15, tahini 10, cumin 3, parsley 15|Soak the bulgur. Fry the chickpeas dry with cumin until crisp. Vegetables around, yogurt with lemon and tahini.
Tofu poke bowl|v|2|25|E|tofu 260, brice 110, edam 120, cuc 200, carrot 150, rcab 150, soy 12, lime 15, ginger 4|Boil the rice. Bake the tofu at 210 °C for 20 minutes. Build the bowls, soy, lime and ginger dressing.
Turkey pita with cucumber salad|v|2|15|E|tbreast 280, pita 150, cuc 300, tom 250, gyog 120, dill 8, lettuce 100, lemon 10, oil 8, paprika 2|Fry the turkey strips with paprika. Mix cucumber, yogurt and dill. Fill the pitas.
Chicken Waldorf with apple|v|2|15|N2|chx 300, apple 250, celeriac 200, lettuce 200, gyog 160, walnut 20, lemon 15, rye 100|Poach or grill the chicken. Toss with apple, grated celeriac, yogurt and lemon. Walnuts on top, rye on the side.
Kale salad with white beans and egg|v|2|20|N2|kale 200, white_b 350, egg 165, carrot 150, lemon 25, parm 12, oil 8, apple 120|Rub the kale with lemon and oil until soft. Add beans, carrot and apple, hard-boiled eggs and parmesan on top.
Cottage cheese salad bowl with rye|v|1|10|E|cottage 250, cuc 150, tom 150, radish 60, pepper 100, spring 15, rye 70, pumps 8|Chop the vegetables, stir into the cottage cheese, seeds on top. Rye on the side.
Pasta salad with chicken and broccoli|v|2|25|N3|chx 280, wpasta 130, broc 250, tom 250, gyog 100, basil 15, lemon 15, olive 20, oil 5|Boil pasta and broccoli, cool under water. Toss with grilled chicken, tomato, olives and a yogurt and basil dressing.
Sardine and bean salad|v|2|10|E|sardine 110, white_b 350, tom 300, onion 40, rocket 100, lemon 20, bread 60|Mix the beans and vegetables, sardines on top, dress with lemon.
Greek yogurt with walnuts and prunes|n|1|5|E|gyog 170, prune 25, walnut 8|Chop the prunes and nuts over the yogurt.
Yogurt with berries and chia|n|1|5|N2|gyog 150, blue 120, chia 10|Stir and leave 10 minutes so the chia softens.
Cottage cheese with tomato and pepper|n|1|5|E|cottage 150, tom 100, pepper 80, pumps 8|Chop the vegetables over the cottage cheese, seeds on top.
Cottage cheese with pineapple|n|1|5|E|cottage 160, pine 130, almond 8|Dice the pineapple over the cottage cheese, almonds on top.
Apple with peanut butter|n|1|5|E|apple 180, pb 15|Slice the apple, dip.
Pear with ricotta and cinnamon|n|1|5|E|pear 170, gyog 110, ricotta 20, cinnamon 1|Slice the pear, mix the ricotta and yogurt, cinnamon on top.
Hummus with vegetable sticks|n|1|5|E|hummus 50, carrot 120, pepper 100, cuc 100|Cut the vegetables in sticks, dip.
White bean dip with vegetables|n|4|10|N3|white_b 400, gyog 100, lemon 25, garlic 5, oil 12, carrot 400, pepper 300|Blend the beans with yogurt, lemon, garlic and oil. Vegetable sticks to dip.
Tzatziki with pita|n|2|10|N2|gyog 250, cuc 200, garlic 4, dill 8, lemon 10, pita 80|Grate and squeeze the cucumber, stir into the yogurt. Warm pita to dip.
Aubergine dip with rye|n|4|45|N3|egg_p 800, gyog 300, tahini 20, lemon 25, garlic 5, rye 160|Roast the aubergine whole at 220 °C for 35 minutes, scoop out, mash with the rest. Rye to dip.
Roasted chickpeas|n|4|40|N3|chick 480, oil 10, paprika 4, cumin 2|Dry the chickpeas well, toss with oil and spices, 200 °C for 30 minutes. Best the same day.
Edamame with lime|n|2|8|E|edam 300, lime 15|Boil for 5 minutes, lime and chilli on top.
Egg and rye snack|n|1|12|E|egg 55, rye 35, tom 100, cuc 80|Boil the egg hard, slice on rye with tomato and cucumber.
Tuna on crispbread|n|1|5|E|tuna 60, crisp 25, gyog 25, cuc 80|Mix the tuna with yogurt, spread on crispbread, cucumber on top.
Oat and banana cookies|n|6|25|F4|oats 180, banana 300, egg 55, walnut 30, prune 60, cinnamon 3, whey 40|Mash the banana, mix in the rest, shape 12 cookies. 180 °C for 14 minutes. Two each.
Protein oat bars|n|8|35|F4|oats 240, whey 100, pb 60, banana 250, milk 150, apric 80, pumps 30|Mix, press in a lined tin, 170 °C for 20 minutes. Cut into 8 when cold.
Date and nut balls|n|8|15|F4|dates 120, almond 60, oats 100, whey 60, cocoa 15, water 40|Blend, roll 16 balls. Two each. Keep in the fridge.
Black bean brownies|n|8|40|F4|black 400, egg 165, cocoa 40, dates 160, oats 60, bakingp 5, walnut 30, whey 40|Rinse and drain the beans. Blend all but the walnuts, bake with the nuts on top at 180 °C for 22 minutes. Cut into 8.
Carrot and oat muffins|n|8|35|F4|flour 150, oats 100, carrot 250, egg 165, yog 200, apple 150, walnut 30, bakingp 8, cinnamon 4, whey 60|Grate the carrot and apple, mix with the rest, fill 8 muffin holes. 180 °C for 22 minutes.
Blueberry bran muffins|n|8|35|F4|bran 120, flour 120, egg 165, gyog 250, banana 250, blue 200, bakingp 8, whey 30|Mash the banana, mix all, fill 8 holes. 180 °C for 22 minutes.
Zucchini and feta muffins|n|8|40|F3|flour 200, zuc 400, egg 220, cottage 250, feta 30, spring 40, bakingp 6, oil 10|Grate and squeeze the zucchini, mix all, fill 8 holes. 190 °C for 25 minutes.
Baked apples with oats and yogurt|n|4|35|N3|apple 700, oats 60, walnut 25, prune 40, gyog 400, cinnamon 3|Core the apples, fill with oats, chopped prunes and nuts. 180 °C for 28 minutes. Yogurt on the side.
Berry frozen yogurt|n|2|10|E|gyog 250, rasp 150, banana 100|Blend frozen berries and frozen banana with the yogurt. Eat straight away.
Chia pudding with mango|n|2|10|N3|chia 40, soymilk 300, gyog 150, mango 200|Stir chia, soy milk and yogurt, stir again after 10 minutes, leave overnight. Mango on top.
Chocolate protein pudding|n|2|5|N2|gyog 280, whey 25, cocoa 9, banana 120, water 30|Blend until smooth, chill. Leave some banana to slice on top.
Yogurt bark with strawberries|n|4|10|F4|gyog 450, straw 350, pist 40|Spread the yogurt thinly on paper, fruit and nuts on top. Freeze 3 hours, break in pieces. Eat from the freezer.
Popcorn with pumpkin seeds|n|1|8|E|popcorn 25, pumps 12, paprika 1|Pop the corn without oil, toss with the seeds and paprika.
Orange with almonds|n|1|3|E|orange 200, almond 18|Peel and slice the orange, almonds on the side.
Kefir with berries and flax|n|1|3|E|kefir 250, straw 150, flax 12|Blend, or stir with ground flax.
Beetroot hummus with carrots|n|4|10|N3|chick 300, beetc 200, tahini 20, lemon 25, garlic 4, gyog 100, carrot 500|Blend all but the carrots. Carrot sticks to dip.
Turkey and cucumber rolls|n|1|10|E|tbreast 80, cuc 120, gyog 30, pepper 60, rye 25|Grill thin turkey slices through, cool. Spread with yogurt, roll around the vegetables. Rye on the side.
Roasted broccoli with lemon and almonds|d|4|25|N3|broc 900, almond 25, lemon 20, oil 12, garlic 5|210 °C for 18 minutes with the oil and garlic. Lemon and almonds on top.
Red cabbage and apple braise|d|4|45|F3|rcab 700, savoy 200, apple 250, onion 100, vinegar 25, oil 8|Soften the onion, add the rest and 150 ml water, cover 35 minutes.
Carrot and white cabbage slaw with yogurt|d|4|10|N2|cab 500, carrot 300, yog 200, lemon 20, mustard 6, apple 120|Shred, dress, leave 10 minutes.
Green beans with tomato and garlic|d|4|30|F3|gbean 800, tomc 400, onion 120, garlic 8, dill 10, oil 14|Soften the onion, add the rest, simmer 20 minutes.
Cauliflower mash|d|4|20|F3|caul 900, white_b 240, yog 120, garlic 5, oil 10|Boil the cauliflower 12 minutes, drain well, blend with the rest.
Spinach with garlic and yogurt|d|4|15|F3|spinf 900, onion 100, garlic 8, yog 250, oil 10|Soften the onion and garlic, add the spinach until dry. Yogurt off the heat.
Roasted Brussels sprouts with walnuts|d|4|30|N3|sprout 800, walnut 20, balsamic 15, oil 10|Halve, 210 °C for 22 minutes with the oil. Vinegar and walnuts on top.
Roasted root vegetables|d|4|45|N3|carrot 400, parsnip 300, beet 300, celeriac 300, oil 16|Cut in even pieces, 200 °C for 35 minutes. Thyme or rosemary if you like.
Mushrooms with parsley and garlic|d|4|15|F3|mush 900, garlic 10, parsley 30, oil 14, peas 200|Fry hard in batches so they brown, garlic, peas and parsley for the last 2 minutes.
Cucumber and radish salad with dill|d|4|10|E|cuc 600, radish 250, gyog 200, dill 15, lemon 15, chick 200|Slice, dress with yogurt, lemon and dill. Chickpeas on top.
Warm bean and tomato salad|d|4|15|N2|white_b 600, tom 400, onion 60, parsley 25, lemon 25, oil 14|Warm the beans, toss with the rest.
Bulgur pilaf with vegetables|d|4|25|F3|bulgur 200, carrot 200, pepper 200, onion 120, peas 150, oil 12|Soften the vegetables, add bulgur and 420 ml water, cover 12 minutes.
Asparagus and pea saute|d|2|12|E|aspar 350, peas 200, lemon 15, oil 6, parm 8|Fry the asparagus 5 minutes, add the peas for 3. Lemon and parmesan on top.
Baked sweet potato wedges|d|4|35|N3|sweet 1000, paprika 5, oil 14, yog 150|210 °C for 28 minutes, turn once. Yogurt to dip.
`;

export const LIBRARY: LibraryRecipe[] = RECIPES.trim().split('\n').map((line) => {
  const [name, meal, portions, minutes, keep, items, how] = line.split('|');
  const main = meal === 'm' || meal === 's';
  return {
    name, meal: MEALS[meal], portions: Number(portions), minutes: Number(minutes),
    items: items.split(', ').map((x) => { const [k, g] = x.split(' '); return [INGREDIENTS[k][0], Number(g)] as [number, number]; }),
    prep: {
      freezes: keep[0] === 'F', fridge_days: keep === 'E' ? 1 : Number(keep[1]), how,
      meal: MEALS[meal], portions: Number(portions), batch: main && keep !== 'E',
    },
  };
});

export const LIBRARY_NAMES: Record<number, string> = Object.fromEntries(Object.values(INGREDIENTS));

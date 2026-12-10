# Species

## Description

A species is a data definition that the tree code reads, so adding or tuning a kind of tree changes no code. Every tree type the rally game placed before maps to a species that resembles it.

## Fields

- name, unique.
- axiom and rules ([Grammar.rules](./Grammar.md#rules)).
- iterations and a segment cap.
- branching angle, length scale, radius at the base and radius decay.
- tropism vector and strength.
- bark: its measured albedo, a scanned tile with its normal map (or a procedural one, birch's white papery bark among them) and its tiling along the branch length, the young shoots' colour it turns from as a branch thickens, and an optional darker foot (birch); `shade`, how much sky a closed stand's canopy takes from its trunks and crown underside (broadleaf, optional; every tree's own crown already shades the wood under it, the sides less than the tops); the shoots' tip radius (pipe model, [Grammar.turtle](./Grammar.md#turtle)).
- foliage kind, conifer needles or broadleaf, with its cluster sprite atlas (a leaf style), sprite size and a colour palette ([Foliage](./Foliage.md#foliage)).
- a variant count.
- LOD settings that override the defaults ([Lod](./Lod.md#lod)).
- a scale range for instances.

## Builders

Most species come from a family builder in trees/species.ts that writes the grammar from a few shape numbers, so a new or retuned species changes numbers, not rules:

- `shrub`: stems rising from a stool (count, stool radius), upright and longest in the centre, leaning out at the rim, so the bush is a dome whose rim reaches the ground; a leaf cluster on every internode; `arch` bows the stems over (bramble canes), `crook` bends them.
- `conifer`: a bare bole with dead stubs, then whorls of limbs whose length follows a crown shape (cone, umbrella, column) and whose angle rises up the crown; needles only on the outer limb generations (`leafFrom`), so the whorls read as layers. Side sprays are needle tufts on the limb with no wood of their own, so the branch budget draws every limb's axis out to its needles. Optional, for an open crown: sprays only on the outer generations (`sprayFrom`), a wide limb-length spread (`limbJitter`), a share of dead limbs (`deadLimbs`), limbs curving up (`curl`) and stubs on only some metres of the bole (`stubs`).
- `broadleaf`: a bole with two low limbs forking into three leaders that bifurcate; `crook` bends the limbs, `leafFrom` leaves the inner limbs bare (a crown in clumps with limbs showing: the oak, hornbeam and locust, so sky shows between the clumps), `stems` grows a coppice from one stool.
- Poplar, cypress, hedge cypress, birch, sapling and willow keep rules of their own. The cypresses hang their fronds on the limbs only (none on the leader) and keep the limbs thin enough to draw, so every frond grows from wood.

## Types

- The maps place trees by the tree type ids of the old catalog, and each type grows as a species built to match the map data's description of it. A pine looks like a pine, a poplar like a poplar.
- pine_tree is a pine, a Scots pine: one straight leader, a foot bare to about a quarter of its height but for dead stubs, then an open, irregular cone of near-level limbs curving up, needle tufts on their outer ends and sky between them.
- plantation_pine is a plantation pine: a full, dense cone down to a short foot like the young planted hillside stands, as tall as the pine, grown cheaper (fewer, larger sprites).
- black_pine is a black pine, an Austrian black pine: a long straight trunk bare but for dead stubs, under a flat umbrella of dark needle clumps on curving limbs, some of them died back, with gaps between.
- tall_black_pine is a black pine of a closed stand, about 16-21 m: a slim trunk bare to over half its height but for a few dead stubs, under a ragged, open crown about 0.4 of its height: needle tufts along the outer half of near-level limbs that curve up, a fifth of the limbs died back to bare stubs, so sky shows between the clumps; dark grey bark (Vodno's trail start).
- hemlock_tree is an eastern hemlock, about 12-19 m: a broad, dense, very dark cone on a short bare foot, uneven drooping limbs and a nodding leader (`nod`), needled low (Pennsylvania hollows, Rattler).
- white_pine is an eastern white pine, about 17-22 m, the tallest conifer: a straight dark-grey trunk bare to about 0.4 of its height, long level limbs in open tiers with sky between them, a ragged flattened plume on top, pale blue-green needles in long, fine bundles drawn as soft tassels at the twig ends (its own `longpine` atlas, trees/leaftex.ts `tassel`; side twigs with two tufts each, `sprayLeaves`) (Rattler).
- juniper is a juniper, a dark dense cone of spreading needled limbs, widest near the foot and needled almost to the ground, 2 to 3.5 m, drive-through.
- oak_tree is an oak, a broad irregular field tree with a forking trunk and a rounded crown.
- beech_tree is a mountain beech: a tall straight smooth pale-grey trunk under a dense rounded crown.
- walnut_tree is a walnut, a big yard tree: a thick short trunk under a dense, dark, round crown wider than it is tall.
- fruit_tree is a fruit tree, an apple or plum: a short trunk and a low, wide, round crown about half an oak's height.
- pale_tree is a plane, a plane or ash with a long grey-white trunk and an open yellow-green crown of palmate leaves.
- birch_tree is a birch: a slender white trunk to the top, short climbing limbs with hanging strands of twigs and small leaves, a light airy crown.
- young_tree is a sapling, a slender elm or ash, its crown taller than wide and starting to yellow.
- poplar_tree is a poplar, a Lombardy poplar: tall and columnar, short upswept limbs close to the trunk, the tallest tree.
- willow_tree is a willow, a weeping willow: a short thick trunk, three limbs arching out round a central one that fills the dome's top, and long curtains of hanging shoots, drawn as thin olive wood with leaf cards along them, that stop above the ground.
- bush is a bush, a low leafy roadside shrub.
- scrub_bush is scrub, Mediterranean hill scrub: dark olive, low and wide.
- hazelnut_tree is a hazel, a plantation hazelnut: a multi-stemmed upright bush with a fresh green crown, 3 to 4 m.
- thicket_shrub is a thicket, hawthorn and blackthorn brush: white blossom in spring, red and brown in autumn.
- hornbeam_tree is a hornbeam / oak coppice: two or three slender smooth grey stems from one stool under a narrow crown of small bright-green leaves.
- broom_shrub is flowering broom: upright green switches, covered in yellow in spring, 1 to 2 m.
- cypress_tree is a Mediterranean cypress: a tall dark narrow column of short limbs close to the stem, 8 to 12 m (Vodno's church yards and suburb).
- hedge_cypress is a hedge cypress (leyland / arborvitae): a fuller, greener column on a broad base, 6 to 9 m, planted in rows along lot fences and field edges of Ajvatovci's start row.
- locust_tree is a black locust (acacia), a street and garden tree: a tall open crown of light feathery leaves on a dark furrowed trunk.
- bramble_shrub is bramble and wild rose: a low arching tangle of green canes, 0.8 to 1.4 m, for forest edges and verges.
- bare_oak, bare_locust and dead_pine are dead / leafless trees (`bareSpecies`: no sprites, finer twigs, three variants); the dead pine is a grey snag of short level limbs, half broken back to stubs. They stand only in rare dead patches ([Placement.dead patches](./Placement.md#variants)).
- A quarter of a broadleaf's variants grow a thin crown (`foliage.sparse`: an old, windswept or ailing tree), and `foliage.cover` thins a whole species: dropped leaf points keep their sprite size, so the sky shows through gaps.
- A broadleaf's low limbs are steeper and shorter than its crown limbs (long level ones sag under tropism below the crown); a variant has one low limb, none or a pair, and its crown splits into three leaders, two or four, and a single stem leans a few degrees. The black pines' limbs fork now and then (`forks`); the other conifers keep layered whorls.
- Bushes, scrub, hazels, thickets, brambles and junipers are drive-through. The other trees collide on their trunk, the poplar on its trunk alone.
- Conifers wear needle sprays and the other species leaf bunches. Leaf colours are measured albedo ([Foliage.colour](./Foliage.md#colour)); bark too: smooth grey beech about 0.18 luminance, white birch about 0.45, furrowed oak, locust and pine about 0.09, black pine about 0.085.
- The common forest species, pine, oak, bush and scrub, have six variants; the rest have four, to keep the draw calls of a map with many species in budget.

## Seasons

- A stage has a season, spring, summer or autumn. A species' palette is its summer look; a table gives the species that change their own spring and autumn palettes, from measured leaves: a bright yellow-green flush in spring, blossom on the fruit tree and thicket, yellow (birch, hornbeam, walnut, locust), copper (beech), dull yellow-brown (oak) and red (scrub, thicket, bramble) in autumn. Conifers hardly change, the juniper and cypresses never do.
- A broadleaf's spring and autumn palettes are ramps from the least to the most turned leaf, from measured leaves (`trees/seasons.ts`). Trees turn about a week apart, so each variant has its own stage (autumn wider than spring, centred near peak colour), and a crown turns from its top and outside in (birch, poplar and willow from the inside).
- A season changes the leaves only: their colours and, on a broadleaf, their cover. Autumn crowns have shed about a quarter of their leaves; spring ones are a fifth short and their leaves a fifth smaller, so the branches show through more. Its variants grow from the summer seeds, so a tree is the same tree all year, the same leaf points go bare every time, and the season is part of the species hash, so each has its own cached variants.
- Late autumn (an autumn month from November on, `seasonal`'s `month`): a broadleaf keeps about a sixth of its leaves (oak a third, bramble more, broom all), their ramp the turned end of autumn's faded towards a dead leaf's brown, and draws the fine twigs the leaves hid (thinner twig cut, larger branch budget), the same skeleton.

## Checks

- A test checks every type's proportions and colours against its description: a columnar poplar, cypress, hedge cypress and juniper, a pine taller than wide and bare below a fifth of its height, a plantation pine as tall with fewer sprites, a walnut and a willow wider than tall, a black pine crown in its top third and the tall black pine's above 55 % of its height, half again as tall, a hemlock needled below a fifth of its height, a white pine taller than the pine and bare to over a third, pale birch and plane bark, needles on the conifers, autumn reds on the thicket, a cypress darker than the beech, low bushes, a fruit tree under an oak and a poplar over it.

## Identity

A species definition has a content hash; any change to it invalidates anything cached from the old one. It does not change the variant seeds ([Placement.variants](./Placement.md#variants)).

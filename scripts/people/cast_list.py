"""The spectator cast of cast.py: who they are and what they wear (MakeHuman asset folder names)."""


# Grey that the game tints (uniform.py).
NEUTRAL = '#c8c8c8'


def who(gender, age, weight, height, skin, hair, eyes, clothes, race='caucasian', brows='eyebrow001', **more):
    macro = dict(gender=gender, age=age, weight=weight, height=height, muscle=0.5)
    return dict(macro=macro, race=race, skin=skin, hair=hair, eyes=eyes, brows=brows, clothes=clothes, **more)


def man(*a, **k):
    return who(1.0, *a, **k)


def woman(*a, **k):
    return who(0.0, *a, **k)


CAST = {
    'jacket': man(0.55, 0.55, 0.55, 'young_caucasian_male', 'short02', 'brown', ['male_casualsuit05', 'shoes05']),
    'stripes': man(0.7, 0.75, 0.45, 'middleage_caucasian_male', 'short04', 'grey',
                   ['male_casualsuit03', 'punkduck_comfortable_sneakers', 'spamrakuen_tbm_glasses_frames_01'],
                   brows='eyebrow004'),
    'sweater': man(0.5, 0.45, 0.48, 'young_caucasian_male', 'short01', 'blue',
                   ['mindfront_knitted_sweater_01', 'punkduck_male_classic_jeans', 'toigo_ankle_boots_male'],
                   tuck=[('punkduck_male_classic_jeans', 'mindfront_knitted_sweater_01')],
                   headwear=('beanie', '#3a4a66'), brows='eyebrow002'),
    'capman': man(0.85, 0.6, 0.5, 'old_caucasian_male', 'short04', 'brownlight',
                  ['elvs_male_shirt_untucked_bd1', 'cortu_cargo_pants', 'shoes04'],
                  tuck=[('cortu_cargo_pants', 'elvs_male_shirt_untucked_bd1')], headwear=('cap', '#8c1f1c'),
                  brows='eyebrow003'),
    'whitetee': man(0.45, 0.45, 0.45, 'young_african_male', 'afro01', 'brown',
                    ['male_casualsuit06', 'culturalibre_sneakers'], race='african', brows='eyebrow005',
                    # The asset's printed logo, painted out.
                    blank={'male_casualsuit06': (0, 0, 1, 0.42)}),
    'fedora': man(0.65, 0.65, 0.5, 'middleage_caucasian_male', 'short02', 'green',
                  ['male_casualsuit01', 'shoes02', 'fedora01']),
    'polo': man(0.55, 0.5, 0.55, 'young_caucasian_male2', 'short01', 'brown',
                ['namuhekam_male_polo_shirt', 'mindfront_male_trousers_1', 'shoes06'],
                tuck=[('mindfront_male_trousers_1', 'namuhekam_male_polo_shirt')], headwear=('cap', '#1c3f8a'),
                brows='eyebrow007'),
    'redknit': woman(0.5, 0.5, 0.45, 'young_caucasian_female', 'ponytail01', 'bluegreen',
                     ['mindfront_knitted_sweater_02', 'elvs_jeans_straight_leg', 'toigo_ankle_boots_male'],
                     tuck=[('elvs_jeans_straight_leg', 'mindfront_knitted_sweater_02')], brows='eyebrow006'),
    'hoodie': woman(0.45, 0.5, 0.6, 'young_caucasian_female2', 'braid01', 'brown',
                    ['elvs_hooded_sweat_jacket1', 'punkduck_female_tight_jeans', 'punkduck_comfortable_sneakers'],
                    tuck=[('punkduck_female_tight_jeans', 'elvs_hooded_sweat_jacket1')], brows='eyebrow008'),
    'fisher': woman(0.6, 0.6, 0.5, 'middleage_caucasian_female', 'long01', 'brownlight',
                    ['toigo_fisherman_sweater', 'mindfront_female_trousers_1', 'shoes02'],
                    tuck=[('mindfront_female_trousers_1', 'toigo_fisherman_sweater')], brows='eyebrow009',
                    lift=['toigo_fisherman_sweater']),
    'kofta': woman(0.55, 0.55, 0.55, 'young_caucasian_female', 'braid01', 'blue',
                   ['mindfront_lusekofta', 'elvs_jeans_bootcut', 'toigo_ankle_boots_female'],
                   tuck=[('elvs_jeans_bootcut', 'mindfront_lusekofta')], headwear=('beanie', '#a8323a'),
                   brows='eyebrow010'),
    'vesttop': woman(0.45, 0.45, 0.72, 'young_asian_female', 'ponytail01', 'brown',
                     ['joepal_crude_t-shirt_female', 'punkduck_female_tight_jeans', 'punkduck_running_shoes_01'],
                     tuck=[('punkduck_female_tight_jeans', 'joepal_crude_t-shirt_female')], race='asian',
                     headwear=('cap', '#e6e2d8'), brows='eyebrow001'),
    'elder': woman(0.9, 0.65, 0.4, 'old_caucasian_female', 'bob02', 'grey',
                   ['janexx_old_female_sweater', 'mindfront_female_trousers_1', 'toigo_flats'],
                   tuck=[('mindfront_female_trousers_1', 'janexx_old_female_sweater')], brows='eyebrow012'),
    'blouse': woman(0.5, 0.55, 0.5, 'young_african_female', 'culturalibre_hair_05', 'brown',
                    ['punkduck_lace_up_blouse', 'elvs_jeans_straight_leg', 'punkduck_tennis_shoes'],
                    tuck=[('elvs_jeans_straight_leg', 'punkduck_lace_up_blouse')], race='african', brows='eyebrow006'),
    'hoodman': man(0.5, 0.48, 0.52, 'young_caucasian_male2', 'short02', 'brown',
                   ['elvs_hooded_sweat_jacket1', 'punkduck_male_classic_jeans', 'punkduck_comfortable_sneakers'],
                   tuck=[('punkduck_male_classic_jeans', 'elvs_hooded_sweat_jacket1')],
                   tint={'elvs_hooded_sweat_jacket1': '#3d5a45'}),
    # Cold days only (people-cast.ts COLD_CAST, with 'jacket', 'hoodie' and 'hoodman'): the field jacket and the hooded jacket on
    # other people in other colours (`tint`: the garment's cloth, not the jeans).
    'winter_red': man(0.5, 0.55, 0.5, 'young_african_male', 'short01', 'brown', ['male_casualsuit05', 'shoes05'],
                      race='african', brows='eyebrow005', headwear=('beanie', '#23262c'),
                      tint={'male_casualsuit05': '#8e2a24'}),
    'winter_blue': man(0.65, 0.7, 0.5, 'middleage_caucasian_male', 'short04', 'blue', ['male_casualsuit05', 'shoes04'],
                       brows='eyebrow004', headwear=('cap', '#3a3d42'), tint={'male_casualsuit05': '#2c4a78'}),
    'winter_tan': woman(0.55, 0.5, 0.5, 'middleage_caucasian_female', 'ponytail01', 'brown',
                        ['male_casualsuit05', 'toigo_ankle_boots_female'], brows='eyebrow009',
                        headwear=('beanie', '#5a2f4e'), tint={'male_casualsuit05': '#96784c'}),
    'winter_grey': man(0.45, 0.45, 0.5, 'young_caucasian_male', 'short02', 'green',
                       ['elvs_hooded_sweat_jacket1', 'punkduck_male_classic_jeans', 'toigo_ankle_boots_male'],
                       tuck=[('punkduck_male_classic_jeans', 'elvs_hooded_sweat_jacket1')],
                       headwear=('beanie', '#c4661c'), tint={'elvs_hooded_sweat_jacket1': '#6c7078'}),
    'winter_crimson': woman(0.5, 0.5, 0.45, 'young_caucasian_female', 'long01', 'bluegreen',
                            ['elvs_hooded_sweat_jacket1', 'elvs_jeans_straight_leg', 'toigo_ankle_boots_female'],
                            tuck=[('elvs_jeans_straight_leg', 'elvs_hooded_sweat_jacket1')], brows='eyebrow006',
                            headwear=('beanie', '#e6e2d8'), tint={'elvs_hooded_sweat_jacket1': '#a22c34'}),
    'winter_green': woman(0.7, 0.6, 0.45, 'old_caucasian_female', 'bob02', 'grey',
                          ['elvs_hooded_sweat_jacket1', 'mindfront_female_trousers_1', 'shoes02'],
                          tuck=[('mindfront_female_trousers_1', 'elvs_hooded_sweat_jacket1')], brows='eyebrow012',
                          tint={'elvs_hooded_sweat_jacket1': '#2f6a48'}),
    # Staff and trackside (people.ts `staffFigure`). `paint`: cloth left neutral with a mask, so one person serves every
    # team / vest colour (uniform.py); their caps and beanies are painted the same way.
    'team_a': man(0.55, 0.6, 0.55, 'young_caucasian_male', 'short02', 'brown',
                  ['male_casualsuit02', 'cortu_cargo_pants', 'toigo_ankle_boots_male'], top='male_casualsuit02', headwear=('cap', NEUTRAL), paint='suit',
                  gloves=True),
    'team_b': man(0.5, 0.45, 0.6, 'young_african_male', 'short01', 'brown',
                  ['male_casualsuit02', 'cortu_cargo_pants', 'toigo_ankle_boots_male'], top='male_casualsuit02', race='african', brows='eyebrow005', paint='suit'),
    'team_c': woman(0.5, 0.5, 0.55, 'young_caucasian_female', 'ponytail01', 'blue',
                    ['male_casualsuit02', 'mindfront_female_trousers_1', 'toigo_ankle_boots_female'], top='male_casualsuit02', brows='eyebrow006', paint='suit'),
    'team_tee': man(0.75, 0.65, 0.5, 'middleage_caucasian_male', 'short04', 'grey', ['male_casualsuit04', 'cortu_cargo_pants', 'shoes05'], top='male_casualsuit04',
                    brows='eyebrow004', headwear=('cap', NEUTRAL), paint='suit'),
    'team_tee_w': woman(0.5, 0.45, 0.5, 'young_asian_female', 'bob02', 'brown', ['female_casualsuit01', 'mindfront_female_trousers_1', 'shoes02'], top='female_casualsuit01',
                        race='asian', paint='suit'),
    'team_coat': man(0.8, 0.6, 0.5, 'middleage_caucasian_male', 'short02', 'green', ['male_casualsuit05', 'cortu_cargo_pants', 'shoes04'], top='male_casualsuit05',
                     brows='eyebrow002', headwear=('beanie', NEUTRAL), paint='coat'),
    'marshal_m': man(0.7, 0.65, 0.5, 'middleage_caucasian_male', 'short04', 'brownlight',
                     ['male_casualsuit05', 'shoes05'], brows='eyebrow003', headwear=('cap', NEUTRAL), paint='marshal',
                     tint={'male_casualsuit05': '#2a2e36'}),
    'marshal_w': woman(0.55, 0.5, 0.5, 'young_caucasian_female2', 'ponytail01', 'brown',
                       ['male_casualsuit05', 'toigo_ankle_boots_female'], brows='eyebrow008', paint='marshal',
                       tint={'male_casualsuit05': '#2c3e5a'}),
    'photo_m': man(0.6, 0.45, 0.55, 'young_caucasian_male2', 'short01', 'brown', ['male_casualsuit05', 'shoes04'],
                   brows='eyebrow007', headwear=('beanie', NEUTRAL), paint='bib',
                   tint={'male_casualsuit05': '#3a3226'}),
    'photo_old': man(0.85, 0.6, 0.45, 'old_caucasian_male', 'short04', 'blue',
                     ['male_casualsuit05', 'shoes05', 'spamrakuen_tbm_glasses_frames_01'], brows='eyebrow004',
                     headwear=('cap', NEUTRAL), paint='bib', tint={'male_casualsuit05': '#5a2a26'}),
    # Children among the visitors.
    'kid_boy': man(0.19, 0.5, 0.5, 'young_caucasian_male', 'short03', 'brown',
                   ['mindfront_knitted_sweater_01', 'punkduck_male_classic_jeans', 'punkduck_comfortable_sneakers'],
                   tuck=[('punkduck_male_classic_jeans', 'mindfront_knitted_sweater_01')],
                   tint={'mindfront_knitted_sweater_01': '#d09a24'}),
    'kid_girl': woman(0.2, 0.5, 0.5, 'young_caucasian_female', 'ponytail01', 'bluegreen',
                      ['elvs_hooded_sweat_jacket1', 'elvs_jeans_straight_leg', 'punkduck_tennis_shoes'],
                      tuck=[('elvs_jeans_straight_leg', 'elvs_hooded_sweat_jacket1')], brows='eyebrow006',
                      tint={'elvs_hooded_sweat_jacket1': '#b8323a'}),
}

# Half of the light-skinned cast has a Mediterranean tan (cast.py TAN).
for name in ('jacket', 'stripes', 'capman', 'polo', 'redknit', 'hoodie', 'kofta', 'hoodman', 'winter_blue', 'winter_tan',
             'winter_crimson', 'team_a', 'team_coat', 'marshal_m', 'photo_m', 'kid_boy'):
    CAST[name]['tan'] = True

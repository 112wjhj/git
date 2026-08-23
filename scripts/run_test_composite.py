import sys
sys.path.insert(0, 'd:/七遍词/scripts')
from gen_grammar_image import composite

composite(
    scene_path='d:/七遍词/grammar_images/scenes/present_perfect/A_warm_hand_drawn_crayon_illus_2026-08-22T07-26-09.png',
    out_path='d:/七遍词/grammar_images/present_perfect_samples/sample_01.png',
    title='现在完成时',
    structure='have / has + 过去分词',
    desc='过去发生的动作，对现在造成影响，或从过去持续到现在。',
    example='I have finished my homework.'
)

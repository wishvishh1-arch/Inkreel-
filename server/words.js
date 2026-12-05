// Words for draw-and-guess: everyday things most people can sketch in under a minute.
// One word per line group, separated by spaces; multi-word items are listed in MULTI.
const SINGLE = `
apple banana cherry grapes lemon orange pear pineapple strawberry watermelon carrot corn mushroom pumpkin potato tomato
bread cake candy cheese cookie cupcake donut egg hamburger lollipop pancake pizza popcorn sandwich taco
bear bee bird butterfly camel cat chicken cow crab crocodile deer dog dolphin duck elephant fish fox frog giraffe goat
horse kangaroo koala lion monkey mouse octopus owl panda penguin pig rabbit shark sheep snail snake spider squirrel tiger
turtle whale zebra dinosaur dragon unicorn ladybug jellyfish bat worm parrot peacock flamingo hedgehog
airplane bicycle boat bus car helicopter motorcycle rocket ship submarine tractor train truck skateboard scooter
balloon basketball football baseball kite yo-yo trophy medal dice puzzle robot
anchor arrow axe backpack bandage bell book bottle bowl box bridge broom brush bucket candle chair clock coin comb
crown cup door drum envelope fan fence flag flashlight fork glasses guitar hammer hat headphones key ladder lamp
lock magnet map mirror nail necklace needle paintbrush pencil phone piano pillow plate present ring rope ruler
saw scissors shovel sock spoon stamp suitcase sword table tent toothbrush trumpet umbrella vase violin wallet watch
whistle window
beach cactus cloud desert flower forest island leaf moon mountain rainbow river snowman star sun tree volcano wave
lightning tornado snowflake waterfall cave castle house igloo lighthouse pyramid tower windmill
astronaut chef clown doctor farmer firefighter ghost king knight mermaid ninja pirate queen superhero vampire wizard zombie
alien angel witch cowboy
ear eye foot hand heart nose mouth tooth skeleton brain
bathtub bed couch fridge oven sink toilet television computer camera keyboard laptop microphone
battery calendar chess compass globe hourglass telescope microscope
sleeping running swimming dancing jumping crying laughing fishing reading singing
fire smoke rain storm shadow bubble footprint spiderweb nest
`;
const MULTI = ['hot dog', 'ice cream', 'teddy bear', 'light bulb', 'magnifying glass', 'treasure chest', 'traffic light', 'fire truck', 'roller coaster', 'paper plane'];

export const WORD_LIST = [...new Set([...SINGLE.trim().split(/\s+/), ...MULTI])];

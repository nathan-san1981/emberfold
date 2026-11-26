# Emberfold

A solo village card game for phone or desktop. A handful of settlers, one cart, a cold valley.
Each season you are dealt three cards (usually one to build, one for supplies, one for your people or a gamble)
and play one. Then the season plays out: your people work, eat, burn firewood, fall sick, marry and have children.
Families look like family: children take after the parent whose name they carry.

**Play:** open the GitHub Pages link for this repo. Your village saves in your browser.

## Ways to play
- **Start a village**: a short story on Gentle: 3 chapters, 6 years, about half an hour, then an ending that tells what became of everyone.
- **Endless** has no clock. **Challenge** gives you 12 years, with medals for finishing faster with more people.

## Goals
Five chapters take you from a camp to a village with a stone keep:
1. **First Winter**: reach the spring of year 2 with at least 6 people.
2. **Putting Down Roots**: 12 people, a bed for everyone, 3 houses, a storehouse, 10 planks made.
3. **Made Here**: make tools, coats and medicine in the village.
4. **A Proper Village**: 25 people, a meeting hall, a schoolhouse, a harvest festival.
5. **Stone and Smoke**: 35 people, the stone keep, drive off a raid.

Three founders (an elder, a child and a rival) come back in the stories. Wolves, a bog troll and worse live in
the wild: watch for their signs, build a palisade and keep torches lit.

## Difficulty
- **Gentle**: a fuller cart and mild winters; the helper runs everything.
- **Standard**: the helper runs jobs and workshops; lose 4 in 10 of your people and the village can break up.
- **Harsh**: cruel winters and strong raiders; you choose what each workshop makes. Lose 3 in 10 and it can break up.

Builders eat, so building every season drains your stores. When the village starts falling apart,
look for the 🔥 *Hold the village together* card.

## Code
`rules/*.js` hold the game rules, joined into `rules.js` by `node build.mjs`. `client/` is the screen, art and sound.
`node tests/fuzz.mjs` plays random villages looking for crashes; `node tests/policies.mjs` compares play styles;
`node tests/newplayer.mjs` plays like a new player who takes the suggested card; `node tests/families.mjs` checks family looks.

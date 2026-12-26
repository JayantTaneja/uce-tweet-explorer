"""The two clips on the page, under "How this was calculated".

    python animation/page_clips.py        # with Manim CE 0.22, which brings PyAV; no LaTeX. Writes site/clips/.

The concepts in Tagging are what the 8-bit model finds in that sample post. The shuffles in Shuffling are really made, and its numbers counted.
"""
import os
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from manim import *

DARK = os.environ.get('THEME') == 'dark'
SEA, LAND, INK, SOFT, OFF = ('#144756', '#0f3946', '#e9f7f8', '#a9cdd6', '#3d7482') if DARK else ('#d3f0f3', '#fbfdf8', '#0d3340', '#27505e', '#9cc9d1')
HOT, HOT_INK = '#ff7a5c', '#2b0d06'
config.background_color, config.frame_height, config.frame_width = SEA, 8, 8 * 4 / 3
Text.set_default(font='Segoe UI', color=INK)
LEFT_EDGE = -4.75


def label(text, size=30, color=INK, weight='NORMAL'):
    return Text(text, font_size=size, color=color, weight=weight)


def at_left(thing, x, y):
    return thing.move_to([x, y, 0], aligned_edge=LEFT)


class Tagging(Scene):
    POST = 'My cat walked over the keyboard\nand pushed to production.\nThe build passed.'
    ROWS = [('Topics', 'on the map', ['Cats', 'Keyboards', '+2']),
            ('Words and names', 'in the search', ['“push”', '“build”', '+2']),
            ('Language and style', 'how posts are written', ['Past tense', 'First-person feelings'])]

    def construct(self):
        words = VGroup(*[label(line, 32) for line in self.POST.split('\n')]).arrange(DOWN, buff=.16, aligned_edge=LEFT)
        card = RoundedRectangle(corner_radius=.15, width=9.5, height=words.height + .7, stroke_width=0, fill_color=LAND, fill_opacity=1)
        post = VGroup(card, words.move_to(card).align_to(card, LEFT).shift(.4 * RIGHT)).move_to([0, 2.55, 0])
        self.play(FadeIn(post, shift=.2 * UP), run_time=.7)
        self.wait(1.2)

        # Every dot is a question. The ones answered yes light up as the model gets to them.
        across, down = 38, 13
        dots = VGroup(*[Dot([LEFT_EDGE + .12 + x * .25, .1 - y * .25, 0], radius=.07, color=OFF) for y in range(down) for x in range(across)])
        asks = at_left(label('62,311 concepts, each a yes or no', 30, SOFT), LEFT_EDGE, .72)
        self.play(FadeIn(asks), LaggedStart(*[FadeIn(d) for d in dots], lag_ratio=.002), run_time=1)
        yes = [dots[i] for i in [2 * across + 5, 9 * across + 9, 5 * across + 15, 11 * across + 21, 3 * across + 27, 7 * across + 33, 11 * across + 3, across + 19, 6 * across + 23, across + 34]]
        line = Line([LEFT_EDGE, .3, 0], [LEFT_EDGE, -3.1, 0], color=INK, stroke_width=3)
        lit = sorted(yes, key=lambda d: d.get_x())
        self.play(line.animate.shift(9.6 * RIGHT), *[Succession(Wait((d.get_x() - LEFT_EDGE) / 9.6 * 2), d.animate(run_time=.25).set_color(HOT).scale(2.1)) for d in lit],
                  rate_func=linear, run_time=2.3)
        self.play(FadeOut(line), run_time=.2)
        self.wait(.6)

        # They come in three kinds, and each kind has its own place on the page.
        off = VGroup(*[d for d in dots if d not in yes])
        heads, chips, places = VGroup(), [], VGroup()
        for i, (name, place, items) in enumerate(self.ROWS):
            y = .75 - i * 1.5
            heads.add(at_left(label(name, 30, INK, 'BOLD'), LEFT_EDGE, y))
            places.add(label(place, 28, SOFT).move_to([4.75, y, 0], aligned_edge=RIGHT))
            x = LEFT_EDGE
            for item in items:
                text = label('x' + item, 30, HOT_INK)  # The x shows where the line is, so that all chips sit on it.
                line_up, text = text[0], text[1:]
                box = RoundedRectangle(corner_radius=.13, width=text.width + .45, height=.62, stroke_width=0, fill_color=HOT, fill_opacity=1)
                text.shift((box.get_center()[0] - text.get_center()[0]) * RIGHT - line_up.get_center()[1] * UP)
                chips.append(VGroup(box, text).move_to([x, y - .62, 0], aligned_edge=LEFT))
                if item == '+2':  # Two of the dots become this one.
                    chips.append(chips[-1].copy())
                x += box.width + .2
        self.play(FadeOut(off), FadeOut(asks), FadeIn(heads), *[ReplacementTransform(d, c) for d, c in zip(yes, chips)], run_time=1.3)
        self.wait(1)
        self.play(LaggedStart(*[FadeIn(p, shift=.2 * LEFT) for p in places], lag_ratio=.4), run_time=1.2)
        self.wait(3.5)


class Shuffling(Scene):
    SEEN, SIZE, RUNS = (1, 1, 8, 2), 15, 2000   # How many of the 15 posts in each period have the topic.

    def uneven(self, seen):
        """Chi-square, as on the page: how far each period is from an even share."""
        seen, share = np.array(seen), sum(self.SEEN) / (4 * self.SIZE)
        return float(((seen - self.SIZE * share) ** 2).sum() / (self.SIZE * share * (1 - share)))

    def construct(self):
        random = np.random.default_rng(3)
        spots = [np.array([-3.45 + p * 2.3 + (i % 5 - 2) * .34, 2.55 - (i // 5) * .34, 0]) for p in range(4) for i in range(self.SIZE)]
        has = [i < n for n in self.SEEN for i in range(self.SIZE)]
        dots = VGroup(*[Dot(s, radius=.135, color=HOT if on else OFF) for s, on in zip(spots, has)])
        names = VGroup(*[label(str(2023 + p), 28, SOFT).move_to([-3.45 + p * 2.3, 1.42, 0]) for p in range(4)])
        title = at_left(label('Your posts, one topic in coral', 30), LEFT_EDGE, 3.4)
        self.play(FadeIn(title), LaggedStart(*[FadeIn(d) for d in dots], lag_ratio=.01), FadeIn(names), run_time=1)
        self.wait(.8)

        real, zero, unit, floor = self.uneven(self.SEEN), LEFT_EDGE + .2, .52, -2.75
        x = lambda v: zero + v * unit
        axis = Line([zero, floor, 0], [4.75, floor, 0], color=SOFT, stroke_width=2)
        ends = VGroup(at_left(label('even', 28, SOFT), zero, floor - .4), label('uneven', 28, SOFT).move_to([4.75, floor - .4, 0], aligned_edge=RIGHT))
        mark = VGroup(Line([x(real), floor, 0], [x(real), floor + 1.7, 0], color=HOT, stroke_width=6), label('yours', 30, INK, 'BOLD').move_to([x(real), floor + 2.05, 0]))
        self.play(Create(axis), FadeIn(ends), run_time=.6)
        self.play(FadeIn(mark, shift=.3 * DOWN), run_time=.6)
        self.wait(1)

        # Deal the same posts out again, at random, and note how uneven chance alone makes them.
        told = at_left(label('Shuffled', 30), LEFT_EDGE, 3.4)
        self.play(FadeOut(title), FadeIn(told), run_time=.3)
        now, results = list(range(len(dots))), []
        shuffles = [random.permutation(len(dots)) for _ in range(self.RUNS)]
        for order in shuffles:
            results.append(self.uneven([sum(has[d] for d in order[p * self.SIZE:(p + 1) * self.SIZE]) for p in range(4)]))
        step = 1.0
        bins = [int(v // step) for v in results]
        most = max(bins.count(b) for b in set(bins))
        bar = lambda n, b: Rectangle(width=step * unit * .86, height=max(.001, 2.35 * n / most), stroke_width=0, fill_color=SOFT, fill_opacity=1).move_to([x((b + .5) * step), floor, 0], aligned_edge=DOWN)
        falling = VGroup()
        for run, speed in zip(range(3), (1.1, .8, .6)):
            order = shuffles[run]
            self.play(*[dots[d].animate.move_to(spots[place]) for place, d in enumerate(order)], run_time=speed)
            drop = Square(.2, stroke_width=0, fill_color=SOFT, fill_opacity=1).move_to([x((bins[run] + .5) * step), .9, 0])
            falling.add(drop)
            self.play(drop.animate.move_to([x((bins[run] + .5) * step), floor + .1 + .2 * bins[:run].count(bins[run]), 0]), run_time=.45, rate_func=rush_into)
        # Then many more, quickly.
        count = at_left(label(f'Shuffled {self.RUNS:,} times', 30), LEFT_EDGE, 3.4)
        self.play(FadeOut(told), FadeIn(count), run_time=.25)
        every = sorted(set(bins))
        bars = VGroup(*[bar(0, b) for b in every])
        self.add(bars)
        self.remove(falling)
        for upto in (30, 120, 400, 1000, self.RUNS):
            order = shuffles[upto - 1]
            self.play(*[dots[d].animate.move_to(spots[place]) for place, d in enumerate(order)],
                      *[old.animate.become(bar(bins[:upto].count(b), b)) for old, b in zip(bars, every)], run_time=.5)
        beaten = sum(v >= real - 1e-9 for v in results)
        print('REAL', round(real, 2), 'BEATEN', beaten, 'OF', self.RUNS)
        verdict = label(f'as uneven by chance: {beaten} in {self.RUNS:,}', 30).move_to([4.75, .75, 0], aligned_edge=RIGHT)
        self.play(*[dots[d].animate.move_to(spots[d]) for d in range(len(dots))], FadeIn(verdict), run_time=.8)
        self.wait(1.4)
        listed = label('so it is listed', 30, INK, 'BOLD').move_to([4.75, .22, 0], aligned_edge=RIGHT)
        self.play(FadeIn(listed), run_time=.4)
        self.wait(3)


def smaller(source, target):
    """The same clip at about a third of the size."""
    import av
    with av.open(source) as i, av.open(target, 'w', options={'movflags': 'faststart'}) as o:
        out = o.add_stream('libx264', rate=30, options={'crf': '30', 'preset': 'veryslow', 'tune': 'animation'})
        out.width, out.height, out.pix_fmt = 960, 720, 'yuv420p'
        for frame in i.decode(video=0):
            o.mux(out.encode(frame.reformat(format='yuv420p')))
        o.mux(out.encode())


if __name__ == '__main__':
    clips = Path(__file__).resolve().parents[1] / 'site/clips'
    clips.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory() as folder:
        jobs = {(scene, theme): subprocess.Popen([sys.executable, '-m', 'manim', '-r', '960,720', '--fps', '30', '--progress_bar', 'none', '--media_dir', f'{folder}/{theme}{scene[0]}', __file__, scene],
                                                 env={**os.environ, 'THEME': theme}, stdout=subprocess.DEVNULL) for scene in ('Tagging', 'Shuffling') for theme in ('light', 'dark')}
        for (scene, theme), job in jobs.items():
            if job.wait():
                sys.exit(f'{scene} did not render')
            target = clips / f'{scene.lower()}-{theme}.mp4'
            smaller(f'{folder}/{theme}{scene[0]}/videos/page_clips/720p30/{scene}.mp4', str(target))
            print(target.name, target.stat().st_size // 1000, 'KB')

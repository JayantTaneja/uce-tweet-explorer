"""The clip on the Hugging Face model card: how UCE Gemma works, and what the repo holds.

    manim -qh --media_dir <short folder> animation/uce_structure.py UCEStructure

Made with Manim CE 0.22 and no LaTeX. The look follows the speculative decoding clips: grey boxes are frozen,
dashed green is trained, blue is input, orange is what the model computes, purple is memory. All numbers are
real: the scores, the first 12 embedding values and the first 12 weights of each row come from running
"I saw a dog ride in the bus" through the 8-bit model in huggingface/onnx/.
"""
from manim import *
import numpy as np

INK, MUTED, RULE, BAND, GREY_FILL, OFF = "#262626", "#7F7F7F", "#D0D0D0", "#F4F4F4", "#F2F2F2", "#BFBFBF"
BLUE, BLUE_LIGHT = "#4472C4", "#DAE3F3"
ORANGE, ORANGE_LIGHT, ORANGE_DARK = "#ED7D31", "#FBE5D6", "#C55A11"
GREEN, GREEN_DARK = "#70AD47", "#548235"
PURPLE, PURPLE_LIGHT = "#7030A0", "#EADCF4"

config.background_color = WHITE
Text.set_default(font="Calibri", color=INK)

WORDS = "I saw a dog ride in the bus".split()
EMBEDDING = [.022, -.032, .026, -.013, .027, -.003, .054, .042, -.003, -.143, -.017, .002]
ROWS = [   # row in the layer, its name, score, first 12 of 768 weights
    (35, "Animal-related content", 1.000, [106, 31, 25, -24, -49, 11, 33, 12, 6, 16, -38, -67]),
    (610, "Bus transit systems,\nroutes, and operators", .910, [-50, 30, 95, -54, -24, 19, 39, 45, 54, -66, -33, -88]),
    (1402, "Wedding-related content", .000, [-62, 35, 64, -32, 104, 29, -51, -17, -97, -23, -73, -114]),
    (7168, "Dog-related content", .998, [-29, -57, -68, -39, -51, -21, 76, 19, -11, -66, 63, 64]),
    (38068, "The word “bus” and\nbus-related text", 1.000, [-35, 5, 44, 21, 81, -35, -12, -20, 27, -55, 26, -22]),
    (40061, "The word “ride”\nand its forms", .978, [16, 22, 71, 22, 65, -63, -3, 26, 24, -27, -34, -48]),
]
CUTOFF, ACTIVE = .923, 9
SIZES = [("Original", 542, 192), ("int8", 314, 54)]    # MB: the text model, then the concept layer

COL_X, COL_W = -5.4, 2.8                        # the text model's column
VEC_X, VEC_Y, CELL = -3.2, 0.85, 0.2            # the embedding, standing upright
MAT_X, ROW_Y, ROW_DY = -1.4, 2.0, 0.62          # left edge of the weights; first row; row spacing
BOX = (-2.2, 1.45, -1.8, 2.4)                   # the concept layer: left, right, bottom, top
BAR_X, BAR_W, NAME_X = 1.7, 1.4, 4.0
FILE_X, CAPTION_Y = 1.85, -3.5


def shade(value, biggest, color):
    return interpolate_color(ManimColor(WHITE), ManimColor(color), .12 + .88 * (abs(value) / biggest) ** .6)


class UCEStructure(Scene):
    def construct(self):
        self.caption = None
        self.build_column()
        self.pill = self.make_pill("UCE Gemma")
        self.add(self.pill, self.column)
        self.play(self.say("Text in, a sparse binary vector over 62,311 labelled concepts out."), run_time=.6)
        self.wait(1.8)
        self.embed()
        self.layer()
        self.score()
        self.cut()
        self.repo()
        self.size()

    # ---------- the steps ----------
    def embed(self):
        self.play(self.swap("Backbone: EmbeddingGemma 2"),
                  self.say("EmbeddingGemma 2, mean-pooled and L2-normalized: a 768-d embedding x."), run_time=.7)
        frame = self.ring(self.words, ORANGE, .1).set_fill(ORANGE, .07)
        self.play(Create(frame), run_time=.4)
        for box in (self.model, self.average):
            self.play(frame.animate.become(self.ring(box, ORANGE, .1).set_fill(ORANGE, .07)), run_time=.7)
        self.vector = self.cells(EMBEDDING, ORANGE).arrange(DOWN, buff=0).move_to([VEC_X, VEC_Y, 0])
        wire = self.arrow(self.average.get_right(), self.vector.get_left() + .06 * LEFT)
        wire.put_start_and_end_on([self.average.get_right()[0], VEC_Y, 0], [VEC_X - CELL / 2 - .06, VEC_Y, 0])
        dots = self.dots(DOWN).next_to(self.vector, DOWN, buff=.12)
        names = VGroup(Text("Embedding x", font_size=22).next_to(self.vector, UP, buff=.15),
                       Text("768-d", font_size=19, color=MUTED).next_to(dots, DOWN, buff=.12))
        self.play(GrowArrow(wire), FadeOut(frame), run_time=.5)
        self.play(LaggedStart(*[FadeIn(c, shift=.15 * RIGHT) for c in self.vector], lag_ratio=.06),
                  FadeIn(names), FadeIn(dots), run_time=1)
        self.embedding = VGroup(wire, self.vector, dots, names)
        self.wait(2)

    def layer(self):
        left, right, bottom, top = BOX
        outline = RoundedRectangle(corner_radius=.12, width=right - left, height=top - bottom, stroke_color=GREEN, stroke_width=2.5)
        outline.move_to([(left + right) / 2, (top + bottom) / 2, 0])
        self.box = DashedVMobject(outline, num_dashes=90, dashed_ratio=.6)
        title = Text("Concept layer (trained)", font_size=22).next_to(outline, UP, buff=.12)
        self.weights, self.names, numbers = VGroup(), VGroup(), VGroup()
        for i, (row, name, _, weights) in enumerate(ROWS):
            y = ROW_Y - i * ROW_DY
            self.weights.add(self.cells(weights, GREEN).arrange(RIGHT, buff=0).move_to([MAT_X + 6 * CELL, y, 0]))
            numbers.add(self.at_right(Text(f"{row:,}", font_size=16, color=MUTED), MAT_X - .1, y))
            self.names.add(self.label(name).move_to([NAME_X, y, 0], aligned_edge=LEFT))
        more = VGroup(*[self.dots(RIGHT).move_to([MAT_X + 12 * CELL + .22, w.get_y(), 0]) for w in self.weights])
        down = self.dots(DOWN).move_to([MAT_X + 6 * CELL, ROW_Y - len(ROWS) * ROW_DY + .22, 0])
        shape = Text("W: 62,311 × 768", font_size=19, color=MUTED).next_to(outline, DOWN, buff=.12)
        self.play(self.swap("Concept layer: one linear layer"),
                  self.say("A single linear layer: W is 62,311 × 768, one row per concept (6 shown)."),
                  Create(self.box), FadeIn(title), run_time=1)
        self.play(LaggedStart(*[FadeIn(VGroup(n, w, m, t), shift=.1 * DOWN) for n, w, m, t in zip(numbers, self.weights, more, self.names)],
                              lag_ratio=.2), run_time=1.8)
        self.play(FadeIn(down), FadeIn(shape), run_time=.4)
        self.concepts = VGroup(self.box, title, numbers, self.weights, more, down, shape)
        self.wait(2.2)

    def score(self):
        self.play(self.swap("Score: sigmoid(Wx + b)"),
                  self.say("score = sigmoid(w · x + b), independently for each concept."), run_time=.7)
        strip = self.vector.copy().set_z_index(4)
        over = lambda i: [[MAT_X + (k + .5) * CELL, ROW_Y - i * ROW_DY + .25, 0] for k in range(12)]
        self.play(LaggedStart(*[c.animate.move_to(p) for c, p in zip(strip, over(0))], lag_ratio=.04), run_time=1.4)
        self.bars, self.values = VGroup(), VGroup()
        axis = Line([BAR_X, ROW_Y + .3, 0], [BAR_X, ROW_Y - 5 * ROW_DY - .3, 0], stroke_color=RULE, stroke_width=2)
        self.play(FadeIn(axis), run_time=.2)
        for i, (_, _, score, _) in enumerate(ROWS):
            y = ROW_Y - i * ROW_DY
            if i:
                self.play(strip.animate.shift(ROW_DY * DOWN), run_time=.35)
            bar = Rectangle(width=max(score * BAR_W, .02), height=.24, stroke_width=0, fill_color=ORANGE, fill_opacity=1)
            bar.move_to([BAR_X, y, 0], aligned_edge=LEFT)
            value = Text(f"{score:.3f}", font_size=19).move_to([BAR_X + BAR_W + .1, y, 0], aligned_edge=LEFT)
            ring = self.ring(self.weights[i], INK, .04)
            self.play(Create(ring), run_time=.6 if not i else .2)
            self.play(GrowFromEdge(bar, LEFT), FadeIn(value), run_time=.9 if not i else .4)
            self.play(FadeOut(ring), run_time=.5 if not i else .1)
            self.bars.add(bar)
            self.values.add(value)
        self.play(FadeOut(strip), run_time=.4)
        self.axis = axis
        self.wait(1.5)

    def cut(self):
        x = BAR_X + CUTOFF * BAR_W
        line = DashedLine([x, ROW_Y + .38, 0], [x, ROW_Y - 5 * ROW_DY - .38, 0], stroke_color=INK, stroke_width=2.5, dash_length=.09)
        tag = Text(f"cutoff {CUTOFF}", font_size=19).next_to(line, UP, buff=.08)
        tally = VGroup(Text("Active concepts", font_size=24, color=MUTED), Text(f"{ACTIVE} of 62,311", font_size=26, weight=BOLD))
        tally.arrange(RIGHT, buff=.2).to_corner(UR, buff=.4)
        self.play(self.swap("Threshold"),
                  self.say(f"Active if score > {CUTOFF} (the authors’ global threshold). Here: {ACTIVE} of 62,311, 4 shown."),
                  Create(line), FadeIn(tag), run_time=1)
        off = [i for i, r in enumerate(ROWS) if r[2] <= CUTOFF]
        self.play(*[self.bars[i].animate.set_fill(OFF) for i in off], *[self.values[i].animate.set_color(OFF) for i in off],
                  *[self.names[i].animate.set_color(OFF) for i in off], FadeIn(tally), run_time=.8)
        self.result = VGroup(self.axis, self.bars, self.values, self.names, line, tag, tally)
        self.wait(3)

    def repo(self):
        ring = self.ring(VGroup(self.column, self.embedding, self.concepts), INK, .12)
        self.play(self.swap("In this repo: the complete model"), self.say("Backbone and concept layer, joined in one ONNX graph: token ids in, concept logits out."),
                  FadeOut(self.result), Create(ring), run_time=1.2)
        files = VGroup(
            self.file("onnx/model_quantized.onnx", [("in", "input_ids, attention_mask"), ("out", "logits: 62,311 per text"), ("out", "sentence_embedding: 768-d")]),
            self.file("concepts.json", [("labels", "the concept names"), ("cutoff", str(CUTOFF)), ("top_k", "at most 128 per text")]))
        files.arrange(DOWN, buff=.32, aligned_edge=LEFT).move_to([FILE_X, 2.75, 0], aligned_edge=UL)
        self.play(LaggedStart(*[FadeIn(f, shift=.15 * RIGHT) for f in files], lag_ratio=.6), run_time=1.6)
        self.wait(3)

    def size(self):
        top, left, unit = -1.25, FILE_X + 1.05, 2.9 / sum(SIZES[0][1:])
        rows = VGroup()
        for i, (name, backbone, layer) in enumerate(SIZES):
            y = top - i * .5
            bars = VGroup(*[Rectangle(width=mb * unit, height=.32, stroke_color=PURPLE, stroke_width=1.5, fill_color=fill, fill_opacity=1)
                            for mb, fill in ((backbone, PURPLE_LIGHT), (layer, PURPLE))]).arrange(RIGHT, buff=0).move_to([left, y, 0], aligned_edge=LEFT)
            rows.add(VGroup(Text(name, font_size=21).move_to([FILE_X, y, 0], aligned_edge=LEFT), bars,
                            Text(f"{backbone + layer} MB", font_size=21, weight=BOLD).next_to(bars, RIGHT, buff=.12)))
        key = VGroup(*[VGroup(Square(.16, stroke_color=PURPLE, stroke_width=1.5, fill_color=fill, fill_opacity=1), Text(name, font_size=18, color=MUTED)).arrange(RIGHT, buff=.1)
                       for name, fill in (("Backbone", PURPLE_LIGHT), ("Concept layer", PURPLE))]).arrange(RIGHT, buff=.35)
        key.move_to([left, top - .97, 0], aligned_edge=LEFT)
        self.play(self.swap("int8 quantization"), self.say("Weight-only int8, one scale per block of 32 weights: 734 MB → 368 MB."),
                  FadeIn(rows[0]), FadeIn(key), run_time=.8)
        self.wait(.6)
        ghost = rows[0][1].copy()
        self.play(Transform(ghost, rows[1][1]), FadeIn(rows[1][0]), FadeIn(rows[1][2]), run_time=1.2)
        self.wait(4)

    # ---------- pieces ----------
    def build_column(self):
        self.words = VGroup(*[self.chip(w) for w in WORDS]).arrange_in_grid(2, 4, buff=(.06, .08)).move_to([COL_X, -2.45, 0])
        self.model = self.solid("EmbeddingGemma 2", 1.9, "24 layers, frozen").move_to([COL_X, -.7, 0])
        self.average = self.solid("Mean pool + L2 norm", .5).move_to([COL_X, VEC_Y, 0])
        self.column = VGroup(self.words, self.model, self.average,
                             self.arrow(self.words.get_top() + .02 * UP, self.model.get_bottom()),
                             self.arrow(self.model.get_top(), self.average.get_bottom()))

    def chip(self, word):
        box = RoundedRectangle(corner_radius=.09, width=.65, height=.42, fill_color=BLUE_LIGHT, fill_opacity=1, stroke_color=BLUE, stroke_width=2)
        return VGroup(box, Text(word, font_size=22).move_to(box))

    def solid(self, name, height, sub=None):
        box = RoundedRectangle(corner_radius=.1, width=COL_W, height=height, fill_color=GREY_FILL, fill_opacity=1, stroke_color=MUTED, stroke_width=2)
        text = VGroup(Text(name, font_size=23), *([Text(sub, font_size=19, color=MUTED)] if sub else [])).arrange(DOWN, buff=.08)
        if text.width > COL_W - .3:
            text.scale_to_fit_width(COL_W - .3)
        return VGroup(box, text.move_to(box))

    def cells(self, values, color):
        biggest = max(map(abs, values))
        return VGroup(*[Square(CELL, stroke_color=color, stroke_width=1, fill_color=shade(v, biggest, color), fill_opacity=1) for v in values])

    def file(self, name, parts):
        title = Text(name, font_size=23, weight=BOLD)
        rows = VGroup()
        for i, (part, what) in enumerate(parts):
            rows.add(self.on_line(part, .2, -.5 - i * .36, GREEN_DARK), self.on_line(what, 1.2, -.5 - i * .36, INK))
        return VGroup(title.move_to([0, 0, 0], aligned_edge=LEFT), rows)

    def on_line(self, text, x, y, color):
        """Text sitting on the line y. (Manim centres text by its outline, so a "g" would lift its neighbours.)"""
        glyphs = Text("x" + text, font_size=21, color=color)
        glyphs.shift([x - glyphs[1].get_left()[0], y - glyphs[0].get_bottom()[1], 0])
        return VGroup(*glyphs[1:])

    def label(self, name):
        return VGroup(*[Text(line, font_size=19) for line in name.split("\n")]).arrange(DOWN, buff=.05, aligned_edge=LEFT)

    def dots(self, direction):
        return VGroup(*[Dot(radius=.025, color=MUTED) for _ in range(3)]).arrange(direction, buff=.05)

    def arrow(self, start, end):
        return Arrow(start, end, buff=0, stroke_width=2.5, color=INK, tip_length=.13, max_tip_length_to_length_ratio=.6)

    def ring(self, target, color, buff):
        return SurroundingRectangle(target, buff=buff, corner_radius=.12, color=color, stroke_width=3.5).set_z_index(5)

    def at_right(self, text, x, y):
        return text.move_to([x, y, 0], aligned_edge=RIGHT)

    def make_pill(self, text):
        label = Text(text, font_size=28, color=WHITE, weight=BOLD)
        box = RoundedRectangle(corner_radius=.22, width=label.width + .5, height=.5, fill_color=INK, fill_opacity=1, stroke_width=0)
        return VGroup(box, label.move_to(box)).to_corner(UL, buff=.4)

    def swap(self, text):
        old, self.pill = self.pill, self.make_pill(text)
        return FadeTransform(old, self.pill)

    def say(self, text):
        new = Text(text, font_size=27).move_to([0, CAPTION_Y, 0])
        if new.width > 13.2:
            new.scale_to_fit_width(13.2)
        old, self.caption = self.caption, new
        return FadeIn(new) if old is None else Succession(FadeOut(old, run_time=.3), FadeIn(new, run_time=.4))

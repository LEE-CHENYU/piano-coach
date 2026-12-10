"""Practice transcription of Roland Goretzki's public-domain Peters edition (Mutopia 921).
The pickup is its own practice unit. The turn and two grace notes are written out.
"""
from fractions import Fraction as F

from editions import bar, line


def notes(names, tie=''):
    """Space-separated pitches, with the score's written accidentals."""
    group = []
    for name in names.split():
        accidental = name[1:-1]
        pitch = 12 * (int(name[-1]) + 1) + {'C':0,'D':2,'E':4,'F':5,'G':7,'A':9,'B':11}[name[0]]
        group.append((pitch + accidental.count('#') - accidental.count('b'), name, tie))
    return group


def melody(*groups):
    return line(*[(duration, *notes(names, *tie)) for duration, names, *tie in groups])


def eighths(*groups):
    return line(*[(F(1,2), *notes(chord)) for count, chord in groups for _ in range(count)])


def prelude():
    opening = melody((3,'B4'), (1,'C5'))
    answer = melody((3,'A4'), (1,'B4'))
    # A short grace B borrows the last eighth of a quarter beat before the A.
    grace = melody((2,'F#4','1'), (F(7,8),'F#4','-1'), (F(1,8),'B4'), (1,'A4'))
    half, triplet, short = F(1,2), F(1,3), F(1,16)
    right = [
        melody((F(3,4),'B3'), (F(1,4),'B4')),
        opening, opening, opening, melody((3,'B4'), (1,'Bb4')),
        answer, answer, melody((3,'A4'), (F(3,4),'B4'), (F(1,4),'A4')),
        melody((3,'A4'), (1,'G#4','1')),
        melody((1,'G#4','-1'), *((half,p) for p in 'A4 B4 D5 C5 E4 A4'.split())),
        melody((3,'F#4'), (1,'A4')), grace,
        melody(*[(half,p) for p in 'G4 F#4 C4 B3 D#4 F#4'.split()],
               *[(triplet,p) for p in 'D5 C5 B4'.split()]),
        opening, opening, opening,
        melody((F(3,4),'B4'), (F(1,4),'A#4'), (F(3,4),'A#4'),
               *[(short,p) for p in 'B4 A#4 G##4 A#4'.split()],
               (1,'G5'), (F(3,4),'F#5'), (F(1,4),'E5')),
        melody(*[(half,p) for p in 'E5 D#5 C6 D#5 D#5 E5 G5 B4'.split()]),
        melody((half,'D5'), (half,'C5'), (triplet,'E5'), (triplet,'E4'), (triplet,'A4'),
               (F(3,2),'F#4'), (half,'A4')),
        grace, melody((3,'F#4','1'), (F(3,4),'F#4','-1'), (F(1,4),'E4')),
        melody((3,'E4'), (1,'F#4')), melody((3,'E4'), (1,'F#4')), melody((2,'E4')),
        melody((2,'E3 F#3 B3 E4'), (2,'D#3 F#3 B3 D#4')), melody((3,'E3 G3 B3 E4')),
    ]
    opening_chord = eighths((8,'G3 B3 E4'))
    left = [
        [], opening_chord,
        eighths((4,'F#3 A3 E4'), (4,'F#3 A3 Eb4')),
        eighths((4,'F3 A3 Eb4'), (2,'F3 A3 D4'), (2,'F3 G#3 D4')),
        eighths((4,'E3 G#3 D4'), (2,'E3 G3 D4'), (2,'E3 G3 C#4')),
        eighths((4,'E3 G3 C4'), (4,'E3 F#3 C4')),
        eighths((4,'E3 F#3 C4'), (4,'D#3 F#3 C4')), eighths((8,'D3 F#3 C4')),
        eighths((4,'D3 F3 C4'), (4,'D3 F3 B3')), eighths((2,'C3 E3 B3'), (6,'C3 E3 A3')),
        eighths((2,'B2 E3 A3'), (2,'B2 D#3 A3'), (4,'C3 E3 A3')),
        eighths((4,'B2 D#3 A3'), (4,'C3 E3 A3')), melody((1,'B2 D#3 A3')), opening_chord,
        eighths((4,'F#3 A3 E4'), (4,'F3 A3 Eb4')),
        eighths((2,'F3 Ab3 Eb4'), (2,'F3 Ab3 D4'), (4,'E3 G#3 D4')),
        eighths((2,'E3 G3 D4'), (2,'E3 G3 C#4'), (2,'C#3 E3 A#3'), (2,'C3 E3 A3')),
        eighths((1,'B1 B2'), (3,'A3 C4 F#4 A4'), (1,'G3 B3 D#4 F#4'), (3,'G3 B3 E4')),
        eighths((2,'A3 C4 E4'), (1,'A2'), (1,'E3 F#3 C4'), (2,'B2 E3 B3'), (2,'C3 E3 A3')),
        eighths((4,'B2 E3 B3'), (4,'C3 E3 A3')),
        eighths((4,'B2 E3 B3'), (2,'B2 D#3 B3'), (2,'B2 D#3 A3')),
        eighths((4,'C3 G3'), (2,'C3 Bb3'), (2,'C3 E3 A3')),
        eighths((2,'B2 E3 A3'), (2,'B2 E3 G#3'), (4,'B2 E3 G3')),
        melody((2,'Bb2 C3 G3')), melody((2,'B1 B2'), (2,'B1 F#2 B2')), melody((3,'E1 E2')),
    ]
    bars = [bar(length, r, l) for length, r, l in zip([1]+[4]*24+[3], right, left, strict=True)]
    bars[0]['fingers'] = {'right': {'59':[1], '71':[5]}}
    for i in (1, 2, 3, 13, 14, 15):
        bars[i]['fingers'] = {'right': {'71':[4], '72':[5]}}
    bars[4]['fingers'] = {'right': {'71':[4], '70':[3]}}
    return bars

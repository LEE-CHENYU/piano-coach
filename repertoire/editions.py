"""Practice editions. Time is in quarter notes, C4 is MIDI 60."""
from fractions import Fraction as F
from collections import defaultdict
import csv


def bar(length, right, left):
    return dict(length=F(length), right=right, left=left)


def line(*items):
    """Consecutive (duration, pitch...) groups. A duration alone is a rest."""
    at, result = F(0), []
    for duration, *notes in items:
        length = F(duration)
        if notes:
            result.append((at, length, notes, 1))
        at += length
    return result


def sarabande():
    r, l = line, line
    bars = [
        bar(6,r((2,57,62,65),(2,57,62,65),(1,),(1,64,67)),l((2,50),(2,38))),
        bar(6,r((2,57,61,64),(2,57,61,64)),l((3,45),(1,46),(1,45),(1,43))),
        bar(6,r((2,60,65,69),(2,60,65,69),(1,),(1,67,70)),l((2,41,53),(2,41,53))),
        bar(6,r((2,60,64,67),(2,60,64,67),(1,),(1,66,69)),l((3,48),(1,48),(1,46),(1,45))),
        bar(6,r((2,62,67,70),(2,62,67,70),(1,),(1,69,72)),l((2,43),(2,55),(2,43))),
        bar(6,r((2,62,65,69),(2,62,65,69),(1,),(1,69)),l((2,50),(2,50),(1,),(1,48))),
        bar(6,r((2,69,74),(2,67,74),(1,),(1,76)),l((2,46),(2,58))),
        bar(6,r((2,64,69,73),(2,64,69,73)),
            l((2,57),(1,),(1,55),(1,53),(1,52))+[(F(2),F(2),[45],2)]),
    ]
    theme = bars + bars[:4] + [
        bar(6,r((2,62,67,70),(2,60,67,70),(1,),(1,72)),l((1,43),(1,55),(1,52),(1,55),(1,48),(1,52))),
        bar(6,r((3,60,65,69),(1,69),(1,74),(1,73)),l((3,53),(1,50),(2,58))),
        bar(6,r((1,74),(1,76),(2,77),(1,76),(1,74)),l((2,55),(2,57),(2,45))),
        bar(6,r((2,65,69,74),(2,65,69,74)),l((2,50),(2,38))),
    ]

    fingers = {
        (57,62,65):[1,3,5], (64,67):[3,5], (57,61,64):[1,3,5],
        (60,65,69):[1,3,5], (67,70):[3,5], (60,64,67):[1,3,5], (66,69):[3,5],
        (62,67,70):[1,3,5], (69,72):[3,5], (62,65,69):[1,2,5],
        (69,74):[2,5], (67,74):[1,5], (64,69,73):[1,3,5], (60,67,70):[1,3,5],
        (65,69,74):[1,2,5],
    }
    for measure in theme:
        measure['fingers']={'right':{','.join(map(str,ns)):fingers[tuple(ns)] for _,_,ns,_ in measure['right'] if tuple(ns) in fingers}}
    return theme


def fur_elise():
    q=F(1,4)
    def six(*ns): return line(*[(q,(n,'D#5','') if n==75 else n) for n in ns])
    def melody(first,*tail): return line((2*q,first),(q,),*[(q,(n,'D#5','') if n==75 else n) for n in tail])
    am,em=six(45,52,57),six(40,52,56)
    phrase=six(76,75,76,71,74,72)
    return [bar(2*q,six(76,75),[]),bar(6*q,phrase,[]),
            bar(6*q,melody(69,60,64,69),am),bar(6*q,melody(71,64,68,71),em),
            bar(6*q,melody(72,64,76,75),am),bar(6*q,phrase,[]),
            bar(6*q,melody(69,60,64,69),am),bar(6*q,melody(71,64,72,71),em),
            bar(4*q,line((1,69)),am)]


def ave_maria():
    # Vocal entrance (source bars 3–6). Keep the melodic outline and bass changes.
    return [
        bar(4,line((1.5,70),(.25,69),(.25,70),(2,74)),line((1,46),(1,43),(2,41))),
        bar(4,line((1,70),(1,),(1,72),(.5,70),(.5,69)),line((2,43),(1,39),(1,41))),
        bar(4,line((1,70),(.5,),(.5,74),(1,74),(.5,69),(.5,67)),line((4,46))),
        bar(4,line((1,74),(1,73),(1,72),(1,69)),line((2,45),(2,42))),
    ]


def moonlight(path):
    bars=[bar(4,[],[]) for _ in range(69)]
    groups=defaultdict(list)
    with open(path) as source:
        for r in csv.DictReader(source,delimiter='\t'):
            key=(int(r['mc']),r['staff'],int(r['voice']),4*F(r['mc_onset']),4*F(r['duration']))
            groups[key].append((int(r['midi']),r['name'],r['tied']))
    for (n,staff,voice,at,length),notes in groups.items():
        bars[n-1]['right' if staff=='1' else 'left'].append((at,length,notes,voice))
    return bars


CATALOG = [
    ('sarabande','Sarabande','George Frideric Handel','D minor · HWV 437','Complete 16-bar theme','3/2','1f',72,
     [(1,'Opening phrase'),(5,'Answer'),(9,'Theme returns'),(13,'Final cadence')],
     'https://www.mfiles.co.uk/scores/handel-suite-in-dm-sarabande.htm'),
    ('ave-maria','Ave Maria','Franz Schubert','B-flat major · D 839','Four-bar vocal theme study','4/4','2f',54,
     [(1,'Vocal entrance')],'https://www.mutopiaproject.org/ftp/SchubertF/D839/SchubertF-D839_AveMaria/SchubertF-D839_AveMaria.ly'),
    ('fur-elise','Für Elise','Ludwig van Beethoven','A minor · WoO 59','Opening theme with pickup','3/8','0',54,
     [(1,'Pickup'),(2,'Opening theme'),(6,'Return')],'https://www.mutopiaproject.org/ftp/BeethovenLv/WoO59/fur_Elise_WoO59/fur_Elise_WoO59.ly'),
    ('moonlight','Moonlight Sonata','Ludwig van Beethoven','C-sharp minor · Op. 27 No. 2','Complete first movement','2/2','4s',52,
     [(1,'Introduction'),(5,'Melody enters'),(23,'Middle section'),(42,'Return'),(60,'Closing passage')],
     'https://github.com/DCMLab/beethoven_piano_sonatas/blob/main/MS3/14-1.mscx'),
    ('chopin-prelude-e-minor','Prelude in E minor','Frédéric Chopin','E minor · Op. 28 No. 4','Pickup and 25 bars','2/2','1s',48,
     [(1,'Pickup'),(2,'Opening phrase'),(10,'Melody unfolds'),(14,'Opening returns'),(17,'Stretto'),(24,'Closing cadence')],
     'https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=921'),
]

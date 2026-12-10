import tempfile
import threading
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch

import practice_history as h
import next_practice as coach


class NextPracticeTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        root=Path(self.temp.name)
        self.locations=patch.multiple(h,ROOT=root,CLIPS=root/'clips',LOCAL=threading.local())
        self.locations.start()
        h.setup()

    def tearDown(self):
        h.db().close()
        self.locations.stop()
        self.temp.cleanup()

    def take(self, task, start, events, gap=False):
        name,slug,hand,_,_=coach.CHECKS[task]
        meta=dict(mode="practice check",check=task,label=name,piece=slug,hand=hand,before=True,
                  phrase=[69,64,67,69,72] if task=="reading" else [])
        rows=[("start",0,meta)]+[("attack",t,dict(pitch=p,velocity=70)) for t,p in events]
        if gap:rows.append(("gap",events[-1][0]+.1,{}))
        rows.append(("end",events[-1][0]+.5,dict(reason="interrupted" if gap else "complete")))
        key=str(uuid.uuid4())
        h.ingest([dict(run=key,n=i,at=start+t,kind=k,data=d) for i,(k,t,d) in enumerate(rows)])
        return key

    def test_reading_octave_retries_next_day_and_signal(self):
        start=1700000000
        notes=list(enumerate([81,64,67,69,72],1))
        self.take("reading",start,notes)
        p=coach.plan()
        one=p["checks"]["reading"]
        self.assertEqual((one["cold"],one["firstCorrect"],one["exact"],one["extra"]),(True,False,4,1))
        self.assertNotEqual(p["phrase"],tuple([69,64,67,69,72]))
        self.take("reading",start+600,notes)
        self.assertFalse(coach.plan()["checks"]["reading"]["cold"])
        next_id=self.take("reading",start+86400,[(i+1,p) for i,p in enumerate([69,64,67,69,72])])
        two=coach.plan()["checks"]["reading"]
        self.assertTrue(two["cold"]);self.assertEqual(two["previous"]["exact"],4)
        self.take("reading",start+86400+20,notes,True)
        final=coach.plan(next_id)
        self.assertFalse(final["checks"]["reading"]["valid"])
        self.assertEqual(final["saved"]["id"],next_id)
        self.assertNotEqual(final["cards"]["repair"]["title"],"Read a fresh phrase")

    def test_coordination_pitch_pulse_and_stopped_take(self):
        targets=coach.score_targets("coordination")
        pts=[(1+t["beat"]*60/36+i*.02,p) for t in targets for i,p in enumerate(t["pitches"])]
        self.take("coordination",1700000000,pts)
        result=coach.plan()["checks"]["coordination"]
        self.assertEqual((result["span"],result["firstBreak"],result["exact"]),(4,None,len(targets)))
        truncated=[(t+(.9 if i>=4 else 0),p) for i,(t,p) in enumerate(pts[:8])]
        self.take("coordination",1700000600,truncated)
        result=coach.plan()["checks"]["coordination"]
        self.assertEqual((result["firstPulse"]["bar"],result["firstBreak"]["reason"],result["span"]),(2,"pulse",1))
        self.take("coordination",1700001200,pts[:2])
        result=coach.plan()["checks"]["coordination"]
        self.assertEqual((result["span"],result["firstBreak"]["reason"]),(1,"stopped"))

    def test_retention_chord_and_rest_with_extra_attacks(self):
        targets=coach.score_targets("retention")
        notes=[(1+t["beat"]+i*.03,p) for t in targets for i,p in enumerate(t["pitches"])]
        notes.extend([(4.2,73),(4.8,74)])
        self.take("retention",1700000000,sorted(notes))
        r=coach.plan()["checks"]["retention"]
        self.assertTrue(r["firstCorrect"]);self.assertEqual(r["extra"],2)
        self.assertEqual(r["wrongByBar"][1],2)
        self.assertAlmostEqual(r["change"],2.97,places=2)

    def test_prior_guided_practice_disqualifies_cold(self):
        start=1700000000
        key=str(uuid.uuid4())
        meta=dict(mode="one bar",label="Sarabande",piece="sarabande",bar=1,hand="right",total=1)
        rows=[('start',meta),('hit',dict(step=0,beat=0,target=[69],pitch=69)),('end',dict(reason='complete'))]
        h.ingest([dict(run=key,n=i,at=start+i,kind=k,data=d) for i,(k,d) in enumerate(rows)])
        self.take("retention",start+30,[(1,57)])
        self.assertFalse(coach.plan()["checks"]["retention"]["cold"])

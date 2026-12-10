import json
import tempfile
import threading
import time
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch

import practice_history as h

class HistoryTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        root=Path(self.temp.name)
        self.locations=patch.multiple(h,ROOT=root,CLIPS=root/'clips',LOCAL=threading.local())
        self.locations.start()
        h.setup()

    def tearDown(self):
        h.db().close();self.locations.stop();self.temp.cleanup()

    def bar(self,times,start=None,wrong=False):
        start=start or time.time()-10
        run=str(uuid.uuid4())
        events=[('start',0,dict(label='Passacaglia',mode='one bar',bar=3,hand='right',total=len(times)))]
        for i,t in enumerate(times):
            d=dict(step=i,beat=i*.5,pitch=60,velocity=80,target=[60])
            if wrong and i==2:events.append(('wrong',t-.1,{**d,'pitch':61}))
            events.append(('hit',t,d))
        events.append(('end',times[-1],dict(reason='complete')))
        return run,[dict(run=run,n=i,at=start+t,kind=k,data=d) for i,(k,t,d) in enumerate(events)]

    def test_order_retry_and_two_passes(self):
        run,rows=self.bar([0,.5,1,1.5,2],time.time()-60)
        h.ingest(rows[-2:]);h.ingest(rows[:-2]);h.ingest(rows)
        summary=h.history()
        self.assertEqual(summary['attempts'],1)
        self.assertEqual(summary['advice']['level'],'Clean pass')
        h.ingest(self.bar([0,.5,1,1.5,2])[1])
        summary=h.history()
        self.assertTrue(summary['skills'][0]['stable'])
        self.assertEqual(summary['advice']['level'],'Ready to connect')

    def test_slow_transition_wrong_and_manual(self):
        r,rows=self.bar([0,.5,1,3.5,4,4.5,5])
        h.ingest(rows);d=h.details(r)
        self.assertEqual((d['slow']['step'],d['slow']['extraSeconds']),(4,2))
        self.assertEqual(h.history()['advice']['level'],'Smoothing the transition')
        r,rows=self.bar([0,.5,1,1.5,2],wrong=True);h.ingest(rows)
        self.assertEqual(h.review(r)['counts']['wrong'],1)
        self.assertFalse(h.review(r)['clean'])
        r,rows=self.bar([0,.5,1,1.5,2]);rows[2]['kind']='skip';h.ingest(rows)
        self.assertFalse(h.review(r)['clean'])
        self.assertFalse(h.history()['skills'][0]['stable'])

    def test_midi_export_release_and_pedal(self):
        t=time.monotonic();a=h.wall(t)
        for msg,delay in [([144,45,85],0),([176,64,127],.1),([128,45,31],.6)]:
            h.record_midi(msg,delay,t+delay)
        rows=[e for e in h.export_records(a-1,a+2) if e['type']=='midi']
        self.assertEqual([v['action'] for v in rows],['press','control','release'])
        self.assertAlmostEqual(rows[2]['heldSeconds'],.6,places=3)
        self.assertEqual(h.history()['presses'],1)

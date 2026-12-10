"""The learner's chosen Sarabande takes, shared by native and browser windows."""
import json
import math
import time
from uuid import UUID

from practice_history import db


def decoded(row):
    return dict(id=row['id'], savedAt=row['saved'], intent=row['intent'], notes=json.loads(row['notes'])) if row else None


def latest():
    return decoded(db().execute('SELECT * FROM voicing_reference ORDER BY saved DESC, rowid DESC LIMIT 1').fetchone())


def save(value):
    key = str(UUID(value['id']))
    intent, notes = value['intent'], value['notes']
    if intent not in ('melody', 'bass') or not isinstance(notes, list) or len(notes) != 8:
        raise ValueError('Expected a pair of four-note chords')
    for i, chord in enumerate((notes[:4], notes[4:])):
        for pitch, velocity, start, duration in chord:
            if type(pitch) is not int or type(velocity) is not int or not 1 <= velocity <= 127:
                raise ValueError('Invalid MIDI note')
            if not all(type(n) in (float, int) and math.isfinite(n) for n in (start, duration)) or not 0 <= start < 5 or not 0 < duration <= 5:
                raise ValueError('Invalid note timing')
        if sorted(n[0] for n in chord) != [50 if i == 0 else 38, 57, 62, 65]:
            raise ValueError('Expected the opening of Sarabande')
    with db() as connection:
        current = latest()
        if current and current['id'] == key:
            return current
        connection.execute('INSERT INTO voicing_reference VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET saved=excluded.saved',
                           (key, round(time.time()*1000), intent, json.dumps(notes)))
        return decoded(connection.execute('SELECT * FROM voicing_reference WHERE id=?', (key,)).fetchone())

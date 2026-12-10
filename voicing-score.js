// Notes are [pitch, strike velocity, seconds from first attack, held seconds].
export const opening = [[50,57,62,65],[38,57,62,65]];
export const chordSpacing = 2;

export function readChords(events, end) {
    const chords = [], notes = [], down = new Map();
    for (const [,pitch,velocity,t] of events) {
        const previous = down.get(pitch);
        if (previous) {
            previous[3] = Math.max(.02,t-previous[2]);
            down.delete(pitch);
        }
        if (!velocity) continue;
        const note = [pitch,velocity,t,Math.max(.02,end-t)];
        notes.push(note);
        down.set(pitch,note);
        let chord = chords.at(-1);
        if (!chord || t-chord[0][2] > .20) {
            chord = [];
            chords.push(chord);
        }
        chord.push(note);
    }
    if (chords.length !== 2 || chords.some((chord,i) =>
        chord.length !== opening[i].length || !opening[i].every(p => chord.some(n=>n[0]===p)))) {
        throw Error('Try those two chords again. Press the four keys of each chord together, and release them before the next chord.');
    }
    if (Math.abs(chords[1][0][2]-chords[0][0][2]-chordSpacing) > .55) {
        throw Error('Try again with one chord on each accented click so both takes use the same pace.');
    }
    const start = notes[0][2];
    return notes.map(([pitch,velocity,t,held])=>[pitch,velocity,t-start,held]);
}

export function balances(notes) {
    return opening.map((pitches,i) => {
        const chord=notes.slice(i*4,i*4+4);
        const velocity=p=>chord.find(n=>n[0]===p)[1];
        const top=velocity(pitches.at(-1)), bass=velocity(pitches[0]);
        return {top,bass,inner:[velocity(57),velocity(62)],lead:top-bass};
    });
}

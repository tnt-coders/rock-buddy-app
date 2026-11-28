using RockSnifferLib.Sniffing;

static void Check(int[] pitches, string expected)
{
    var tuning = new ArrangementTuning { OpenStringPitches = pitches, CapoFret = 0, CentsOffset = 0 };
    if (tuning.TuningName != expected)
        throw new Exception($"Expected {expected}, got {tuning.TuningName}");
}

// Seven-string half-step-down tuning and a five-string tuning without Db or Bb.
Check([34, 39, 44, 49, 54, 58, 63], "Bb Eb Ab Db Gb Bb Eb");
Check([29, 32, 39, 42, 44], "F Ab Eb Gb Ab");

// Sharp-side fourths, including all five enharmonic pitch classes across these tunings.
Check([30, 35, 40, 45, 50, 55, 59, 64], "F# B E A D G B E");
Check([37, 42, 47, 52, 56, 61, 66], "C# F# B E G# C# F#");
Check([35, 42, 47, 51, 58], "B F# B D# A#");

// A neutral tuning and the deterministic tie-break for an isolated pitch class.
Check([31, 38, 43, 48, 53, 57, 62], "G D G C F A D");
Check([30, 42, 54, 42, 30], "F# F# F# F# F#");

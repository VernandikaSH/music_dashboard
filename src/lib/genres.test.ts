import { describe, expect, it } from "vitest";
import { genresFromTags, MUSICBRAINZ_MIN_COUNT, withCountryGenre } from "./genres";

const tags = (s: string) =>
  s.split(", ").map((t) => {
    const i = t.lastIndexOf(":");
    return { name: t.slice(0, i), count: Number(t.slice(i + 1)) };
  });

// Real Last.fm top tags for artists in the history (December 2026).
describe("genresFromTags", () => {
  it("skips nationality and label tags, merges spellings", () => {
    expect(genresFromTags(tags("Korean:100, k-pop:84, k-rock:47, rock:43, pop rock:15, Kpop:12, jyp:10, DAY6:2"))).toEqual([
      "K-pop",
      "K-rock",
      "Rock",
    ]);
  });

  it("keeps Last.fm's order, even when K-pop isn't first", () => {
    expect(genresFromTags(tags("electronic:100, BABYMONSTER:82, k-pop:50, pop:43, Kpop:21, indietronica:21"))).toEqual([
      "Electronic",
      "K-pop",
      "Pop",
    ]);
  });

  it("merges rnb and r&b", () => {
    expect(genresFromTags(tags("pop:100, rnb:66, male vocalists:29, r&b:25, slow jams:7, soul:5"))).toEqual(["Pop", "R&B"]);
  });

  it("reads a nationality as a regional genre when that's all there is", () => {
    expect(genresFromTags(tags("taiwanese:100, male vocalists:100, C-pop:17, chinese:17"))).toEqual(["C-pop"]);
    expect(genresFromTags(tags("indonesian:100, rock:25, art pop:16, indie:16"))).toEqual(["Indonesian", "Rock", "Pop"]);
  });

  it("ignores weak tags and junk", () => {
    expect(genresFromTags(tags("seen live:100, female vocalists:80, jazz:9"))).toEqual([]);
    expect(genresFromTags([])).toEqual([]);
  });

  it("stops at three genres", () => {
    expect(genresFromTags(tags("k-pop:100, pop:90, rock:80, hip-hop:70, electronic:60"))).toHaveLength(3);
  });

  it("handles odd spacing and underscores", () => {
    expect(genresFromTags(tags("Hip_Hop:100,   K-Pop  :50"))).toEqual(["Hip hop", "K-pop"]);
  });
});

// Real MusicBrainz genres + tags (vote counts), December 2026.
describe("genresFromTags with MusicBrainz votes", () => {
  it("counts single votes", () => {
    expect(genresFromTags(tags("k-pop:3, dance-pop:1, contemporary r&b:1"), MUSICBRAINZ_MIN_COUNT)).toEqual([
      "K-pop",
      "Pop",
      "R&B",
    ]);
  });
});

describe("withCountryGenre", () => {
  it("puts Indonesian first for Indonesian artists", () => {
    expect(withCountryGenre(["Rock"], "ID")).toEqual(["Indonesian", "Rock"]);
    expect(withCountryGenre([], "ID")).toEqual(["Indonesian"]);
    expect(withCountryGenre(["Pop", "Indonesian", "Rock"], "ID")).toEqual(["Indonesian", "Pop", "Rock"]);
  });

  it("uses the country only when the tags gave nothing", () => {
    expect(withCountryGenre([], "KR")).toEqual(["K-pop"]);
    expect(withCountryGenre(["R&B", "K-R&B"], "KR")).toEqual(["R&B", "K-R&B"]);
    expect(withCountryGenre([], "TW")).toEqual(["C-pop"]);
    expect(withCountryGenre([], "GB")).toEqual([]);
    expect(withCountryGenre([], null)).toEqual([]);
  });
});

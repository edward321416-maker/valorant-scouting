import { test } from "node:test";
import assert from "node:assert/strict";
import { legacyDestination } from "../src/publicEntry.ts";

test("chooser preserves modern routes, explicit pages and share fragments", () => {
  for (const page of ["", "index.html"]) {
    for (const suffix of ["", "?match=1&map=bind", "?match=1&open=bind", "?match=1&view=sheet",
      "?match=1&coach=prep", "?team=2&map=bind", "?teams=", "?scrims=map&map=bind",
      "?example=1#p=abc", "?map=bind#s=abc", "?side=attack#s=abc", "?next=//other.example",
      "?scrims=map&map=bind&example=1", "?teams=&side=attack"]) {
      assert.equal(legacyDestination(new URL("https://app.test/sub/" + page + suffix)), null);
    }
  }
  for (const page of ["teams.html", "prep.html", "path.html", "notindex.html"]) {
    assert.equal(legacyDestination(new URL("https://app.test/" + page + "?example=1#team=7")), null);
  }
});

test("old bookmarks preserve the base, bytes and origin, with no return URL", () => {
  for (const base of ["https://app.test/", "https://app.test//nested/a/"]) {
    for (const page of ["", "index.html"]) {
      for (const suffix of ["?example=1", "?side", "?win=1", "?map=bind", "?habit=x", "?player=x", "?view=sheet",
        "?match=123&map=bind&side=defense", "?%77in=1&next=//evil.test#keep%20me"]) {
        assert.equal(legacyDestination(new URL(base + page + suffix)), base + "prep.html" + suffix);
      }
      for (const suffix of ["#team=7", "#league=Test+League", "?next=//other.test#team=7&map=bind"]) {
        assert.equal(legacyDestination(new URL(base + page + suffix)), base + "teams.html" + suffix);
      }
    }
  }
});

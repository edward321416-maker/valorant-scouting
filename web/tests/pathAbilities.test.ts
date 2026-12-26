// What a player does with an ability, in words (src/path/abilities.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { doesWhat } from "../src/path/abilities.ts";

test("smokes, flashes and walls are named by what they do, the rest by the ability", () => {
  assert.equal(doesWhat("omen", "Dark Cover", false), "smokes");
  assert.equal(doesWhat("yoru", "Blindside", false), "flashes");
  assert.equal(doesWhat("viper", "Toxic Screen", false), "sets the wall");
  assert.equal(doesWhat("viper", "Snake Bite", false), "throws Snake Bite");
  assert.equal(doesWhat("sova", "Recon Bolt", false), "shoots Recon Bolt");
  assert.equal(doesWhat("killjoy", "Alarmbot", true), "sets an Alarmbot");
});

test("a name is found however the data writes it", () => {
  assert.equal(doesWhat("Killjoy", "ALARMBOT", false), "sets an Alarmbot");
  assert.equal(doesWhat("kay/o", "ZERO/POINT", false), "throws ZERO/point");
  assert.equal(doesWhat("KAY/O", "FLASH/drive", false), "flashes");
});

test("before the round starts nobody is flashed: the ability is only put in place", () => {
  assert.equal(doesWhat("vyse", "Arc Rose", true), "sets Arc Rose");
  assert.equal(doesWhat("vyse", "Arc Rose", false), "flashes");
  assert.equal(doesWhat("omen", "Dark Cover", true), "smokes");
});

test("an ability the table does not know is still a sentence", () => {
  assert.equal(doesWhat("miks", "Waveform", false), "uses Waveform");
  assert.equal(doesWhat("viper", "Snake Bites", false), "uses Snake Bites");
});

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { isAuthEnabled } from "./config";

const ORIGINAL = {
  AUTH_SECRET: process.env.AUTH_SECRET,
  AUTH_USERS: process.env.AUTH_USERS,
  AUTH_USERNAME: process.env.AUTH_USERNAME,
  AUTH_PASSWORD: process.env.AUTH_PASSWORD,
};

afterEach(() => {
  restore("AUTH_SECRET", ORIGINAL.AUTH_SECRET);
  restore("AUTH_USERS", ORIGINAL.AUTH_USERS);
  restore("AUTH_USERNAME", ORIGINAL.AUTH_USERNAME);
  restore("AUTH_PASSWORD", ORIGINAL.AUTH_PASSWORD);
});

function restore(key: string, value: string | undefined) {
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
}

describe("auth config", () => {
  it("enables auth from AUTH_SECRET even without ENV users", () => {
    process.env.AUTH_SECRET = "sixteen-char-key!";
    delete process.env.AUTH_USERS;
    delete process.env.AUTH_USERNAME;
    delete process.env.AUTH_PASSWORD;
    assert.equal(isAuthEnabled(), true);
  });

  it("stays off without AUTH_SECRET", () => {
    delete process.env.AUTH_SECRET;
    assert.equal(isAuthEnabled(), false);
  });
});

import { describe, expect, it, vi } from "vitest";

const unlockSound = vi.fn();
vi.mock("@/app/components/board/boardSounds.js", () => ({ unlockSound: () => unlockSound() }));

import { installAudioUnlock, resetAudioUnlockForTests } from "@/app/audioSession.js";

describe("installAudioUnlock", () => {
  it("reactiva el sonido en cada toque de verdad y una sola vez se instala", () => {
    resetAudioUnlockForTests();
    const target = new EventTarget();
    installAudioUnlock(target);
    installAudioUnlock(target);
    target.dispatchEvent(new Event("touchend"));
    target.dispatchEvent(new Event("click"));
    expect(unlockSound).toHaveBeenCalledTimes(2);
    target.dispatchEvent(new Event("pointerdown"));
    expect(unlockSound).toHaveBeenCalledTimes(2);
  });
});

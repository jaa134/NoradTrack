import type { Model } from "../catalog";
import { communications } from "./communications";
import { navigation } from "./navigation";
import { observation } from "./observation";
import { createParts, type Parts } from "./parts";
import { platforms } from "./platforms";
import { stations } from "./stations";

const builders: Record<Model, (parts: Parts) => void> = {
  ...stations,
  ...communications,
  ...navigation,
  ...observation,
  ...platforms,
};

// The loading preview doubles as the Light graphics model. Both versions
// share the detailed model's orientation, origin and scale.
export function createSpacecraftPreview(model: Model) {
  const parts = createParts();
  builders[model](parts);
  return parts.finish();
}

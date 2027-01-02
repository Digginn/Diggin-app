import { requireOptionalNativeModule } from "expo";

export const DigginTutorialWindow = requireOptionalNativeModule<{
  applyNavigationBar(modalTag: number): Promise<void>;
}>("DigginTutorialWindow");

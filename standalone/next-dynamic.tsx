import {
  lazy,
  Suspense,
  type ComponentType,
  type LazyExoticComponent,
} from "react";

type DynamicComponent = ComponentType<Record<string, never>>;

type Loader = () => Promise<{
  default: DynamicComponent;
}>;

export default function dynamic(loader: Loader) {
  const Component: LazyExoticComponent<DynamicComponent> = lazy(loader);

  return function LoadedComponent() {
    return (
      <Suspense fallback={null}>
        <Component />
      </Suspense>
    );
  };
}

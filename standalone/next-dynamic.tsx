import {
  lazy,
  Suspense,
  type ComponentType,
  type LazyExoticComponent,
} from "react";

type Loader<P extends object> = () => Promise<{
  default: ComponentType<P>;
}>;

export default function dynamic<P extends object>(loader: Loader<P>) {
  const Component: LazyExoticComponent<ComponentType<P>> = lazy(loader);

  return function DynamicComponent(props: P) {
    return (
      <Suspense fallback={null}>
        <Component {...props} />
      </Suspense>
    );
  };
}

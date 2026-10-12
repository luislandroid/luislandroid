import { useEffect, useState } from 'react';
import { loadImageUri } from '../lib/imageStore';

export function useImageUri(ref: string | undefined) {
  const [loaded, setLoaded] = useState<{ ref: string; uri: string } | null>(null);
  useEffect(() => {
    let alive = true;
    if (ref) loadImageUri(ref).then((uri) => alive && setLoaded({ ref, uri }));
    return () => {
      alive = false;
    };
  }, [ref]);
  return loaded && loaded.ref === ref ? loaded.uri : null;
}

import { useEffect, useRef, useState } from "react";

// Escribe un texto poco a poco, como si alguien lo dijera. Devuelve lo escrito hasta ahora y una función para repetirlo.
//  - instant: sale ya entero (y callado) salvo que se pida repetirlo.
//  - onStart / onDone: al empezar a escribir y al terminar (aquí se pone la voz y se marca como dicho).
//  - key: si cambia, vuelve a empezar aunque el texto sea el mismo.
export default function useTyped(text, { instant, speed = 24, onStart, onDone, key = 0 }) {
  const [count, setCount] = useState(instant ? text.length : 0);
  const [run, setRun] = useState(0);
  const handledRun = useRef(0);
  const startRef = useRef(onStart);
  startRef.current = onStart;
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  useEffect(() => {
    // Ya escrito: se enseña entero, salvo que se pida repetirlo (tocar el bocadillo).
    if (instant && run === handledRun.current) {
      setCount(text.length);
      return undefined;
    }
    handledRun.current = run;
    setCount(0);
    startRef.current?.();
    let shown = 0;
    const timer = setInterval(() => {
      shown += 1;
      setCount(shown);
      if (shown >= text.length) {
        clearInterval(timer);
        doneRef.current?.();
      }
    }, speed);
    return () => clearInterval(timer);
  }, [text, instant, run, speed, key]);
  return [text.slice(0, count), () => setRun((value) => value + 1)];
}

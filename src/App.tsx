import { useEffect, useRef } from "react";
import { Game } from "./game/engine";

// The whole game is drawn on a single canvas and controlled ONLY by the
// phone's physical keypad (D-pad, OK, 2/4/6/8/5). There are no on-screen controls.
export default function App() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const game = new Game(canvas);
    return () => game.destroy();
  }, []);

  return <canvas ref={ref} className="game-canvas" aria-label="Pac-Man" />;
}

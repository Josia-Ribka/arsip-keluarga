import { useUI } from '../store';

export function HelpPanel() {
  return (
    <div className="modal glass">
      <div className="panel-head">
        <h3>How to watch Aldermoor</h3>
        <button className="btn icon-btn" onClick={() => useUI.getState().setPanel('none')}>
          ✕
        </button>
      </div>
      <div className="note" style={{ fontSize: 13, color: 'var(--muted)' }}>
        Fifty villagers live on this island. Each has a personality, a trade, needs, coins, friendships and a daily routine, and decides what to do on their own: gather, farm, fish, build, trade, research,
        gossip, fall in love, raise children and elect an elder. Watch them, inspect them, and, if you like, play god.
      </div>
      <div className="help-grid">
        <b>Camera</b>
        <span>
          Drag to orbit · right-drag or two fingers to pan · scroll to zoom · <kbd>W</kbd>
          <kbd>A</kbd>
          <kbd>S</kbd>
          <kbd>D</kbd> move · <kbd>Q</kbd>
          <kbd>E</kbd> rotate · <kbd>R</kbd>
          <kbd>F</kbd> zoom · <kbd>Shift</kbd> faster
        </span>
        <b>Villagers</b>
        <span>Click someone to inspect their needs, thoughts and decision breakdown. Double-click (or <kbd>V</kbd>) to follow them.</span>
        <b>Time</b>
        <span>
          <kbd>Space</kbd> pause · <kbd>1</kbd>–<kbd>6</kbd> speed 1× to 40×. One in-game hour lasts 15 seconds at 1×.
        </span>
        <b>Views</b>
        <span>
          <kbd>C</kbd> cinematic director · <kbd>P</kbd> villagers · <kbd>L</kbd> chronicle · <kbd>B</kbd> bubbles · <kbd>G</kbd> statistics · <kbd>Esc</kbd> close
        </span>
        <b>Chronicle</b>
        <span>Click an entry to fly to where it happened.</span>
        <b>Saving</b>
        <span>The world autosaves in your browser every 20 seconds and when you close the tab. Export or import a backup from Settings.</span>
        <b>✨ Divine</b>
        <span>
          You are this island's god. Open a villager's <b>✨ Divine</b> tab to set their luck, life difficulty and fortune, slowly reshape their heart, send a fever or heal, and kindle or sour a bond. The <kbd>M</kbd> panel
          holds miracles: weather, harvests, festivals and newcomers. Nothing is instant: your hand works over hours and days, and villagers start whispering about the signs. Time stops at every birth so you can choose the baby's gift.
        </span>
        <b>Claude</b>
        <span>Optional: add an Anthropic API key in Settings to give villagers Claude-written thoughts, dialogue and decisions.</span>
      </div>
    </div>
  );
}

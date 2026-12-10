import { useNavigate, useParams } from 'react-router-dom';
import { homeFor, useAuth } from '../auth';
import { Button } from '../components/ui';
import { HostScreen } from './HostScreen';
import { PlayerScreen } from './PlayerScreen';
import { useGame } from './useGame';

/** /game/:id — the teacher's big screen or a student's device, depending on who opens it. */
export function GamePage() {
  const id = Number(useParams().id);
  const game = useGame(id);
  const { user } = useAuth();
  const nav = useNavigate();
  const message = (title: string, text: string) => (
    <div className="game">
      <div />
      <div className="ended-screen">
        <div>
          <h2>{title}</h2>
          <p style={{ color: '#cda7f8', marginBottom: 20 }}>{text}</p>
          <Button variant="primary" onClick={() => nav(homeFor(user!.role))}>
            Back to my dashboard
          </Button>
        </div>
      </div>
    </div>
  );
  if (game.cancelled) return message('The game was cancelled', 'Your teacher closed the game before it started.');
  if (game.error) return message('Cannot open this quiz', game.error);
  if (game.role === 'host' && game.host) return <HostScreen game={game} />;
  if (game.role === 'player' && game.player) return <PlayerScreen game={game} />;
  return (
    <div className="game">
      <div />
      <div className="ended-screen">
        <div className="row" style={{ color: '#cda7f8' }}>
          <span className="spinner" /> {game.connected ? 'Joining…' : 'Connecting…'}
        </div>
      </div>
    </div>
  );
}

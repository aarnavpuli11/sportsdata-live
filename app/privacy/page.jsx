import LegalPage from '../legal-page.jsx';
import { PRIVACY } from '../../lib/legal.mjs';

export const metadata = { title: 'Privacy Policy · SportsData Live' };
export default function Privacy() { return <LegalPage title="Privacy Policy" html={PRIVACY} />; }

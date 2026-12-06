import LegalPage from '../legal-page.jsx';
import { TERMS } from '../../lib/legal.mjs';

export const metadata = { title: 'Terms of Use · SportsData Live' };
export default function Terms() { return <LegalPage title="Terms of Use" html={TERMS} />; }

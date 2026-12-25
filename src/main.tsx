import { createRoot } from 'react-dom/client';
import './styles.css';
import { App, Safe } from './App';
import { load } from './data/store';
void load(); createRoot(document.getElementById('root')!).render(<Safe><App /></Safe>);

import { createRoot } from 'react-dom/client';
import { DataProvider } from './data.jsx';
import App from './app.jsx';

createRoot(document.getElementById('root')).render(<DataProvider><App /></DataProvider>);

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AppContainer } from './containers/AppContainer';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppContainer />
  </StrictMode>
);

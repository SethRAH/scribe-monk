import './style.css';
import { startRouter } from './ui/router.ts';
import { TABS, TOOLS } from './ui/tools.ts';

const nav = document.getElementById('tools');
if (!nav) throw new Error('#tools missing');
startRouter(TABS, nav, TOOLS);

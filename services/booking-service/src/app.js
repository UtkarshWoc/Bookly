const express = require('express');
const helmet = require('helmet');
const morgan = require('morgan');
const routes = require('./routes');
const servedBy = require('./middlewares/servedBy');
const { notFound, errorHandler } = require('./middlewares/errorHandler');

const app = express();

app.disable('x-powered-by');
app.use(helmet());
app.use(servedBy);
// Keep raw JSON bytes for Razorpay HMAC-SHA256 webhook signature verification.
app.use('/webhooks/razorpay', express.raw({ type: 'application/json', limit: '200kb' }));
app.use(express.json({ limit: '100kb' }));
morgan.token('req-id', (req) => req.get('x-request-id') || '-');
app.use(morgan(':req-id :method :url :status :response-time ms', { skip: (req) => req.url === '/health' }));

app.use(routes);

app.use(notFound);
app.use(errorHandler);

module.exports = app;

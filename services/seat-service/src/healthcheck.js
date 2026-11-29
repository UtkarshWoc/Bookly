// Container health probe: a real GetSeatMap round-trip exercises gRPC, Redis and MongoDB.
const config = require('./config');
const { grpc, SeatService } = require('./config/grpc');

const client = new SeatService(`127.0.0.1:${config.port}`, grpc.credentials.createInsecure());
const metadata = new grpc.Metadata();
if (config.internalGatewaySecret) metadata.set('x-internal-secret', config.internalGatewaySecret);
const deadline = new Date(Date.now() + 2000);

client.GetSeatMap({ eventId: '__healthcheck__' }, metadata, { deadline }, (err) => {
  client.close();
  process.exit(err ? 1 : 0);
});

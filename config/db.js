import dns from 'node:dns';
import mongoose from 'mongoose';

/**
 * On Windows, Node.js c-ares sometimes defaults to ['127.0.0.1'], causing
 * `querySrv ECONNREFUSED` on `mongodb+srv://` URIs. Fall back to public DNS
 * only when the current resolver list is loopback-only.
 */
const ensureSrvDns = (uri) => {
  if (!uri.startsWith('mongodb+srv://')) return;
  const servers = dns.getServers();
  const isLoopbackOnly =
    servers.length > 0 &&
    servers.every((addr) => addr === '127.0.0.1' || addr === '::1');

  if (isLoopbackOnly) {
    dns.setServers(['1.1.1.1', '8.8.8.8']);
    console.log(
      'DNS resolver was loopback-only (127.0.0.1); switched to 1.1.1.1, 8.8.8.8 for MongoDB SRV lookup.'
    );
  }
};

/**
 * Connect to MongoDB (Atlas or local Compass) and return the active connection.
 */
const connectDB = async () => {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error('MONGODB_URI is not defined in environment variables.');
  }

  ensureSrvDns(uri);
  const conn = await mongoose.connect(uri);
  console.log(`MongoDB connected: ${conn.connection.host}`);
  return conn;
};

export default connectDB;

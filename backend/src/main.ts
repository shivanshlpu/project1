import * as dotenv from 'dotenv';
dotenv.config();

import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { json, urlencoded } from 'express';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bodyParser: false });

  
  app.use(json({ limit: '10mb' }));
  app.use(urlencoded({ extended: true, limit: '10mb' }));

  
  // Security Headers (OWASP Hardening)
  app.use((_req: any, res: any, next: any) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('X-XSS-Protection', '0');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');
    if (process.env.NODE_ENV === 'production') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
    }
    next();
  });

  // Strict & Hardened CORS Configuration
  const configuredOrigins = [
    ...(process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',') : []),
    ...(process.env.CORS_ORIGINS ? process.env.CORS_ORIGINS.split(',') : []),
    ...(process.env.FRONTEND_URL ? [process.env.FRONTEND_URL] : []),
  ]
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  const isProd = process.env.NODE_ENV === 'production';

  const defaultAllowedOrigins = [
    'https://project1-five-ashy-98.vercel.app',
    'https://ahtri-backend.onrender.com',
    ...(isProd
      ? []
      : [
          'http://localhost:5173',
          'http://localhost:3000',
          'http://localhost:8081',
          'http://localhost:4173',
          'http://127.0.0.1:5173',
          'http://127.0.0.1:3000',
          'http://127.0.0.1:4173',
        ]),
  ];

  const allowedOriginsSet = new Set([...configuredOrigins, ...defaultAllowedOrigins]);

  const isTrustedDomain = (origin: string): boolean => {
    if (!origin) return true;
    const normalized = origin.trim().replace(/\/+$/, '');
    if (allowedOriginsSet.has(normalized)) return true;

    if (!isProd) {
      try {
        const parsed = new URL(normalized);
        const host = parsed.hostname.toLowerCase();
        if (host === 'localhost' || host === '127.0.0.1' || host === '10.0.2.2') return true;
        if (host.startsWith('192.168.') || host.startsWith('10.') || host.startsWith('172.')) return true;
      } catch {
        return false;
      }
    }
    return false;
  };

  app.enableCors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      if (isTrustedDomain(origin)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Origin',
      'X-Requested-With',
      'Content-Type',
      'Accept',
      'Authorization',
      'Cache-Control',
      'Pragma',
      'x-user-id',
      'x-user-role',
    ],
    exposedHeaders: ['Content-Range', 'X-Content-Range', 'Authorization'],
    credentials: true,
    maxAge: 86400,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: false,
    }),
  );

  const port = process.env.PORT || 3000;
  await app.listen(port);
  console.log(`\nAHTRI FFA Backend is running on: http://localhost:${port}`);
  console.log(`Endpoints ready for Admin Web and Mobile App`);
}

bootstrap();

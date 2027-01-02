# Portfolio Request – Architecture and Data Flow

## Overview

This diagram illustrates the architecture and data flow of an authenticated portfolio request in Ghostfolio.

It follows a representative request to `GET /api/v1/portfolio/details`, from the Angular client through the NestJS API to the backend services and PostgreSQL database.

## Purpose

The goal is to provide developers with a visual overview of how the main components interact when portfolio data is requested.

It highlights the separation of authentication and authorization responsibilities, the interaction between backend services, and the path between application logic and persistent data.

## Architecture and Data Flow

```mermaid
%%{init: {
  "theme": "base",
  "themeVariables": {
    "background": "#191919",
    "primaryColor": "#424242",
    "primaryTextColor": "#FFFFFF",
    "primaryBorderColor": "#72DDDB",
    "lineColor": "#72DDDB",
    "secondaryColor": "#424242",
    "tertiaryColor": "#424242",
    "clusterBkg": "#191919",
    "clusterBorder": "#72DDDB",
    "edgeLabelBackground": "#424242",
    "fontFamily": "Arial, sans-serif"
  }
}}%%

flowchart TD
    subgraph CLIENT["Angular Client"]
        A["AllocationsPageComponent"]
        B["DataService"]
        C["AuthInterceptor"]
        D["ImpersonationStorageService"]

        A --> B
        B -->|"GET /api/v1/portfolio/details"| C
        D -->|"Optional impersonation ID"| C
    end

    subgraph API["NestJS API"]
        E["AuthGuard / JwtStrategy"]
        F["HasPermissionGuard"]
        G["ImpersonationGuard"]
        H["ImpersonationService"]
        I["ScopeGuard<br/>portfolioRead"]
        J["PortfolioController"]

        E --> F --> G --> I --> J
        G -.-> H
    end

    subgraph SERVICES["Backend Services"]
        K["PortfolioService"]
        L["UserService"]
        M["ActivitiesService"]
        N["AccountService"]

        J --> K
        K --> L
        K --> M
        K --> N
    end

    subgraph PERSISTENCE["Persistence"]
        O["PrismaService"]
        P[("PostgreSQL")]

        O <--> P
    end

    C -->|"Authenticated HTTP request"| E
    H -->|"Resolved user context"| K
    M -->|"Activity data"| O
    N -->|"Account data"| O
    L -->|"User data"| O

    K -->|"Portfolio response"| J
    J -->|"HTTP response"| C
    C --> B
    B --> A

    classDef component fill:#424242,stroke:#72DDDB,color:#FFFFFF,stroke-width:1.5px
    classDef database fill:#424242,stroke:#72DDDB,color:#FFFFFF,stroke-width:2px

    class A,B,C,D,E,F,G,H,I,J,K,L,M,N,O component
    class P database

    style CLIENT fill:#191919,stroke:#72DDDB,color:#FFFFFF
    style API fill:#191919,stroke:#72DDDB,color:#FFFFFF
    style SERVICES fill:#191919,stroke:#72DDDB,color:#FFFFFF
    style PERSISTENCE fill:#191919,stroke:#72DDDB,color:#FFFFFF
```

## Components

| Layer | Responsibility |
|---|---|
| Angular Client | Initiates the portfolio request and handles HTTP communication. |
| Authentication & Authorization | Validates the JWT, checks permissions, resolves impersonation context, and validates the required scope. |
| Backend Services | Processes portfolio data and coordinates the required application services. |
| Persistence | Provides database access through PrismaService and PostgreSQL. |


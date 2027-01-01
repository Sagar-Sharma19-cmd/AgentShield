# ============================================================
# AgentShield Backend — Dockerfile
# ============================================================
# Stage 1: Build with Maven
FROM maven:3.9-eclipse-temurin-17 AS builder

WORKDIR /app

# Copy pom first to cache dependencies
COPY pom.xml .
RUN mvn dependency:go-offline -B

# Copy source and build
COPY src ./src
RUN mvn package -DskipTests -B

# ============================================================
# Stage 2: JRE-only runtime image, non-root
# Ubuntu-based: the Java 17 alpine tag is published for amd64 only, this one for amd64 and arm64.
FROM eclipse-temurin:17-jre-noble

RUN groupadd --system --gid 10001 agentshield \
 && useradd --system --uid 10001 --gid agentshield --no-create-home --shell /usr/sbin/nologin agentshield

WORKDIR /app

# Owned by root: the running process can read the jar but not change it.
COPY --from=builder /app/target/agentshield-backend-*.jar app.jar

USER 10001:10001

EXPOSE 8081

ENTRYPOINT ["java", "-jar", "app.jar"]

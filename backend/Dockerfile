# syntax=docker/dockerfile:1
# Build context is the repository root (the jar embeds schemas/):
#   docker build -f backend/Dockerfile -t ledger-service:local .

# ── build: compile and package, tests run in CI's backend job ───────────
FROM maven:3.9.16-amazoncorretto-21-al2023 AS build
WORKDIR /src
COPY backend backend
COPY schemas schemas
RUN --mount=type=cache,target=/root/.m2 \
    mvn -B -ntp -f backend/pom.xml -pl ledger-service -am -DskipTests -Djacoco.skip=true package

# ── extract: split the Spring Boot jar into layers ordered by how often they change ──
FROM build AS extract
RUN java -Djarmode=tools -jar backend/ledger-service/target/ledger-service-*.jar \
        extract --layers --destination /layers \
    && mkdir -p /layers/dependencies /layers/spring-boot-loader /layers/snapshot-dependencies /layers/application \
    && mv /layers/application/ledger-service-*.jar /layers/application/app.jar

# ── runtime: Corretto 21 JRE, non-root ───────────────────────────────────
FROM amazoncorretto:21.0.13-al2023-headless
WORKDIR /app
COPY --from=extract /layers/dependencies/ ./
COPY --from=extract /layers/spring-boot-loader/ ./
COPY --from=extract /layers/snapshot-dependencies/ ./
COPY --from=extract /layers/application/ ./

# Numeric user: no passwd entry needed, and Kubernetes can verify runAsNonRoot.
USER 10001:10001
EXPOSE 8080
ENV JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=75.0 -XX:+ExitOnOutOfMemoryError"
ENTRYPOINT ["java", "-jar", "app.jar"]

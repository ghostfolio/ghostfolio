#!/bin/sh

set -ex

# Sets <VAR> from the content of the file in <VAR>_FILE (e.g. Docker Secrets)
file_env() {
  var="$1"
  file_var="${var}_FILE"

  eval "value=\"\${$var:-}\""
  eval "file=\"\${$file_var:-}\""

  if [ -n "$value" ] && [ -n "$file" ]; then
    echo "Both $var and $file_var are set, but they are exclusive" >&2
    exit 1
  fi

  if [ -n "$file" ]; then
    if [ ! -r "$file" ]; then
      echo "The file of $file_var ($file) is not readable" >&2
      exit 1
    fi

    value="$(cat "$file")"

    if [ -z "$value" ]; then
      echo "The file of $file_var ($file) is empty" >&2
      exit 1
    fi

    export "$var=$value"
  fi

  unset "$file_var" file file_var value var
}

echo "Reading the environment variables from files"

# Turn off the trace to keep the values out of the container log
set +x

for var in \
  ACCESS_TOKEN_SALT \
  DATABASE_URL \
  DIRECT_URL \
  GOOGLE_SECRET \
  JWT_SECRET_KEY \
  OIDC_CLIENT_SECRET \
  REDIS_PASSWORD \
  $(env | sed -n 's/^\(API_KEY_[A-Z0-9_]*\)_FILE=.*/\1/p'); do
  file_env "$var"
done

set -x

echo "Running database migrations"
npx prisma migrate deploy

echo "Seeding the database"
npx prisma db seed

echo "Starting the server"
exec node main

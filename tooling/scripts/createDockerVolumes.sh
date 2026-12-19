#!/usr/bin/env bash

# Function to create Docker volume
create_volume() {
    docker volume create --name $1
}

# Create Docker volumes
create_volume quewd_db_volume
create_volume quewd_cache_volume

# Opensearch
create_volume quewd_opensearch_1
create_volume quewd_opensearch_2

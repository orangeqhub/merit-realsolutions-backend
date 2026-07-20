'use strict';
const { Model } = require('sequelize');
const {
  PROPERTY_STATUSES,
  AREA_UNITS,
  FURNISHING_OPTIONS,
} = require('../constants/property');

module.exports = (sequelize, DataTypes) => {
  class Property extends Model {
    static associate(models) {
      Property.belongsTo(models.User, {
        foreignKey: 'createdBy',
        as: 'creator',
      });
      Property.belongsTo(models.User, {
        foreignKey: 'updatedBy',
        as: 'updater',
      });
      Property.belongsTo(models.PropertyType, {
        foreignKey: 'propertyTypeId',
        as: 'typeDefinition',
      });
      Property.hasMany(models.PropertyEnquiry, {
        foreignKey: 'propertyId',
        as: 'enquiries',
      });
      Property.hasMany(models.PropertyBookingRequest, {
        foreignKey: 'propertyId',
        as: 'bookingRequests',
      });
      Property.belongsTo(models.User, {
        foreignKey: 'assigneeUserId',
        as: 'assignee',
      });
      Property.belongsTo(models.Builder, {
        foreignKey: 'builderId',
        as: 'builder',
      });
      Property.hasMany(models.PropertySpecificationValue, {
        foreignKey: 'propertyId',
        as: 'specificationValues',
      });
      Property.hasMany(models.PropertyAmenityValue, {
        foreignKey: 'propertyId',
        as: 'amenityValues',
      });
    }
  }

  Property.init({
    uuid: {
      type: DataTypes.UUID,
      allowNull: false,
      unique: true,
      defaultValue: DataTypes.UUIDV4,
    },
    propertyCode: {
      type: DataTypes.STRING,
      allowNull: false,
      unique: true,
    },
    propertyTitle: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    propertyTypeId: {
      type: DataTypes.INTEGER,
      allowNull: true,
    },
    propertyType: {
      type: DataTypes.STRING,
      allowNull: true,
    },
    category: {
      type: DataTypes.STRING,
      allowNull: true,
    },
    description: DataTypes.TEXT,
    shortDescription: DataTypes.TEXT,
    state: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    district: DataTypes.STRING,
    city: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    locality: DataTypes.STRING,
    address: DataTypes.TEXT,
    pincode: DataTypes.STRING,
    latitude: DataTypes.DECIMAL(10, 7),
    longitude: DataTypes.DECIMAL(10, 7),
    googleMapsUrl: DataTypes.STRING,
    price: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      validate: {
        min: 0,
      },
    },
    pricePerSqFt: {
      type: DataTypes.DECIMAL(12, 2),
      validate: {
        min: 0,
      },
    },
    negotiable: {
      type: DataTypes.BOOLEAN,
      defaultValue: false,
    },
    registrationCharges: {
      type: DataTypes.DECIMAL(15, 2),
      validate: {
        min: 0,
      },
    },
    maintenanceCharges: {
      type: DataTypes.DECIMAL(15, 2),
      validate: {
        min: 0,
      },
    },
    totalArea: DataTypes.DECIMAL(12, 2),
    builtUpArea: DataTypes.DECIMAL(12, 2),
    unit: {
      type: DataTypes.STRING,
      validate: {
        isIn: {
          args: [AREA_UNITS],
          msg: `unit must be one of: ${AREA_UNITS.join(', ')}`,
        },
      },
    },
    bedrooms: DataTypes.INTEGER,
    bathrooms: DataTypes.INTEGER,
    facing: DataTypes.STRING,
    parking: DataTypes.INTEGER,
    furnishing: {
      type: DataTypes.STRING,
      validate: {
        isIn: {
          args: [FURNISHING_OPTIONS],
          msg: `furnishing must be one of: ${FURNISHING_OPTIONS.join(', ')}`,
        },
      },
    },
    amenities: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: [],
    },
    documents: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: [],
    },
    ownerName: DataTypes.STRING,
    ownerPhone: DataTypes.STRING,
    ownerEmail: DataTypes.STRING,
    thumbnail: DataTypes.STRING,
    bannerImage: DataTypes.STRING,
    galleryImages: {
      type: DataTypes.JSONB,
      defaultValue: [],
    },
    videoUrl: DataTypes.STRING,
    status: {
      type: DataTypes.ENUM(...PROPERTY_STATUSES),
      allowNull: false,
      defaultValue: 'AVAILABLE',
    },
    isPublished: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    featuredProperty: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    listingPurpose: DataTypes.STRING,
    possessionStatus: DataTypes.STRING,
    assigneeUserId: DataTypes.INTEGER,
    builderId: DataTypes.INTEGER,
    propertyListedBy: DataTypes.STRING,
    listedByName: DataTypes.STRING,
    createdBy: DataTypes.INTEGER,
    updatedBy: DataTypes.INTEGER,
  }, {
    sequelize,
    modelName: 'Property',
    tableName: 'Properties',
    paranoid: true,
    deletedAt: 'deletedAt',
  });

  Property.STATUSES = PROPERTY_STATUSES;

  return Property;
};
